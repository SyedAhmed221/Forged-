import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'node:http';
import { type PoolClient } from 'pg';
import { AppError, ENCODER_MAX_BYTES } from '@tikquick/shared';
import {
  storeOutput,
  toFile,
  remove,
} from '../../../packages/shared/src/storage';
import {
  TikQuick,
  extractFaststartPrefix,
  MAX_INSTANT_PATCH_BYTES,
  type ProviderTimings,
} from './providers/tikquick';
import {
  inspectMedia,
  compressToLimit,
  remuxFaststartMp4,
  needsStereoAacAudio,
  ensureStereoAacAudio,
} from './media';
import { limitsFor } from '../../../packages/shared/src/plans';
import { inspectProviderMedia } from './provider-media';
import {
  claim,
  workerPool,
  workerId,
  updateJob,
  type ClaimedJob,
} from './queue';

if (!process.env.WORKER_DATABASE_URL || !process.env.TIKQUICK_API_KEY)
  throw new Error('Worker configuration is missing');
const provider = new TikQuick({
  key: process.env.TIKQUICK_API_KEY,
  passport: process.env.TIKQUICK_PASSPORT_URL,
  ps: process.env.TIKQUICK_PS_URL,
  encoder: process.env.TIKQUICK_ENCODER_URL,
  encoders: process.env.TIKQUICK_ENCODER_URLS
    ? process.env.TIKQUICK_ENCODER_URLS.split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined,
  chunkBytes: Number(process.env.TIKQUICK_CHUNK_BYTES || 20971520),
  concurrency: Number(process.env.TIKQUICK_CHUNK_CONCURRENCY || 2),
  attempts: Number(process.env.TIKQUICK_CHUNK_MAX_ATTEMPTS || 5),
  retryBaseMs: Number(process.env.TIKQUICK_CHUNK_RETRY_BASE_MS || 600),
});
const stop = new AbortController();
let active: AbortController | undefined;
let dbHealthy = false;
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.on(signal, () => {
    stop.abort();
    active?.abort();
  });
let healthCache: { at: number; online: boolean } | undefined;
let checking: Promise<boolean> | undefined;
async function providerHealth() {
  if (healthCache && Date.now() - healthCache.at < 60000)
    return healthCache.online;
  return (checking ??= fetch(`${provider.ps}/api/psver`, {
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  })
    .then(async (r) => r.ok && (await r.json()).online === true)
    .catch(() => false)
    .then((online) => {
      healthCache = { at: Date.now(), online };
      return online;
    })
    .finally(() => {
      checking = undefined;
    }));
}
const server = createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url === '/healthz') {
    res.statusCode = dbHealthy && !stop.signal.aborted ? 200 : 503;
    res.end(JSON.stringify({ ok: res.statusCode === 200 }));
    return;
  }
  if (
    req.url === '/internal/provider-health' &&
    process.env.INTERNAL_HEALTH_TOKEN &&
    req.headers.authorization === `Bearer ${process.env.INTERNAL_HEALTH_TOKEN}`
  ) {
    res.end(JSON.stringify({ online: await providerHealth() }));
    return;
  }
  res.statusCode = 404;
  res.end('{}');
}).listen(
  Number(process.env.PORT || 8080),
  process.env.WORKER_BIND_HOST || '0.0.0.0',
);

async function processJob(db: PoolClient, job: ClaimedJob) {
  const controller = new AbortController();
  active = controller;
  const signal = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(60 * 60 * 1000),
  ]);
  const disconnected = () => controller.abort();
  db.on('error', disconnected);
  let heartbeatInFlight = false;
  let heartbeatFailures = 0;
  const heartbeat = setInterval(() => {
    if (heartbeatInFlight || controller.signal.aborted) return;
    heartbeatInFlight = true;
    void db
      .query(
        "update video_jobs set lease_expires_at=now()+interval '60 seconds' where id=$1 and worker_id=$2 and status='processing' and not cancel_requested returning id",
        [job.id, workerId],
      )
      .then((r) => {
        heartbeatFailures = 0;
        if (!r.rowCount) controller.abort();
      })
      .catch(() => {
        heartbeatFailures++;
        if (heartbeatFailures >= 4) controller.abort();
      })
      .finally(() => {
        heartbeatInFlight = false;
      });
  }, 10000);
  const dir = await mkdtemp(join(tmpdir(), 'forged-'));
  const outputKey = `output/${job.user_id}/${job.id}.mp4`;
  let completionStarted = false;
  let outputValidationStarted = false;
  let encoderServer: string | undefined;
  let providerTimings: ProviderTimings = {};
  const jobStartedAt = Date.now();
  try {
    const downloadStartedAt = Date.now();
    await toFile(job.source_object_key, join(dir, 'source'), signal);
    const downloadMs = Date.now() - downloadStartedAt;
    const input = await inspectMedia(join(dir, 'source'), signal);
    const billing = (
      await db.query(
        'select status,access_until,test_access_until from billing_accounts where user_id=$1',
        [job.user_id],
      )
    ).rows[0];
    const premium =
      !!billing &&
      (['owner', 'promoter'].includes(billing.status) ||
        (['active', 'trialing'].includes(billing.status) &&
          new Date(billing.access_until).getTime() > Date.now()) ||
        new Date(billing.test_access_until).getTime() > Date.now());
    const limits = limitsFor(premium);
    const allowedSize =
      premium && job.use_encoder ? ENCODER_MAX_BYTES : limits.bytes;
    if (Number(job.input_size_bytes) > allowedSize)
      throw new AppError(
        'PLAN_LIMIT',
        premium
          ? 'Premium videos over 400 MB require re-encoding (source limit 1500 MB).'
          : 'Free videos must be 70 MB or smaller.',
      );
    for (const video of input.streams.filter((s) => s.codec_type === 'video')) {
      const [numerator, denominator = '1'] = (
        video.avg_frame_rate && video.avg_frame_rate !== '0/0'
          ? video.avg_frame_rate
          : video.r_frame_rate || '0/1'
      ).split('/');
      const fps = Number(numerator) / Number(denominator);
      if (
        job.patch_method === 'luna' &&
        ![30, 60].some((rate) => Math.abs(fps - rate) < 0.1)
      )
        throw new AppError(
          'PATCH_METHOD_UNSUPPORTED',
          'Luna requires a 30 or 60 FPS source. Choose Orion for this video.',
        );
      if (!Number.isFinite(fps) || fps <= 0)
        throw new AppError(
          'INVALID_MEDIA',
          'The video frame rate could not be verified.',
        );
      if (
        Math.min(video.width || 0, video.height || 0) > limits.shortEdge ||
        Math.max(video.width || 0, video.height || 0) > limits.longEdge ||
        fps > limits.fps + 0.01
      )
        throw new AppError(
          'PLAN_LIMIT',
          premium
            ? 'Premium supports up to 4K at 120 FPS.'
            : 'Free supports up to 1080p at 60 FPS. Upgrade to Premium for higher limits.',
        );
    }
    await updateJob(db, job.id, { input_metadata: input });
    const hooks = {
      signal,
      progress: async (p: import('./providers/tikquick').ProviderProgress) => {
        const { stage, provider_job_id, ...progress } = p;
        await updateJob(db, job.id, {
          provider_stage: stage,
          progress,
          ...(provider_job_id ? { provider_job_id } : {}),
        });
      },
      beforeComplete: async () => {
        await updateJob(db, job.id, { completion_started: true });
        completionStarted = true;
      },
      onEncoderSelected: (origin: string) => {
        encoderServer = origin;
      },
      onTimings: (timings: ProviderTimings) => {
        providerTimings = timings;
      },
    };
    const source = {
      path: join(dir, 'source'),
      filename: job.filename,
      size: Number(job.input_size_bytes),
    };
    const oversized = premium && Number(job.input_size_bytes) > limits.bytes;
    let localEncodeMs = 0;
    if (oversized) {
      const localEncodeStartedAt = Date.now();
      await updateJob(db, job.id, {
        provider_stage: 'encoding',
        progress: { encoder_percent: 0 },
      });
      const compressed = join(dir, 'compressed.mp4');
      const size = await compressToLimit(
        source.path,
        compressed,
        input.duration,
        limits.bytes,
        signal,
        async (encoder_percent) => {
          await updateJob(db, job.id, {
            provider_stage: 'encoding',
            progress: { encoder_percent },
          }).catch(() => {});
        },
      );
      await inspectMedia(compressed, signal);
      source.path = compressed;
      source.size = size;
      source.filename = 'compressed.mp4';
      localEncodeMs = Date.now() - localEncodeStartedAt;
    }
    const providerStartedAt = Date.now();
    let remuxMs = 0;
    let audioRemuxMs = 0;
    let usedInstantPatch = false;
    let response: Response;
    if (job.use_encoder && !oversized) {
      response = await provider.encoded(
        source,
        hooks,
        job.patch_method || 'orion',
      );
    } else {
      // TikQuick v27 requires stereo AAC-LC audio. Normalize non-stereo/non-AAC
      // or muted sources using -c:v copy (zero video re-encoding) before upload.
      if (!oversized && needsStereoAacAudio(input)) {
        const audioRemuxStartedAt = Date.now();
        const audioFixedPath = join(dir, 'stereo-aac.mp4');
        const hasAudio = input.streams.some((s) => s.codec_type === 'audio');
        try {
          const fixedSize = await ensureStereoAacAudio(
            source.path,
            audioFixedPath,
            hasAudio,
            input.duration,
            signal,
          );
          audioRemuxMs = Date.now() - audioRemuxStartedAt;
          if (fixedSize <= limits.bytes) {
            source.path = audioFixedPath;
            source.size = fixedSize;
            source.filename = `${source.filename.replace(/\.[^.]+$/, '')}.mp4`;
          }
        } catch (audioErr) {
          signal.throwIfAborted();
          audioRemuxMs = Date.now() - audioRemuxStartedAt;
          console.warn(
            JSON.stringify({
              event: 'audio_normalize_skipped',
              job_id: job.id,
              detail:
                audioErr instanceof Error
                  ? audioErr.message.slice(0, 200)
                  : String(audioErr).slice(0, 200),
            }),
          );
        }
      }

      const workerInstantPatchEnabled =
        process.env.TIKQUICK_WORKER_INSTANT_PATCH === 'true';
      let patched: Response | null = null;
      if (workerInstantPatchEnabled) {
        let patchSource = source;
        if (source.size <= MAX_INSTANT_PATCH_BYTES) {
          const alreadyFaststart = await extractFaststartPrefix(
            source.path,
            source.size,
          );
          if (!alreadyFaststart) {
            const remuxStartedAt = Date.now();
            const remuxedPath = join(dir, 'faststart.mp4');
            try {
              const remuxedSize = await remuxFaststartMp4(
                source.path,
                remuxedPath,
                signal,
              );
              remuxMs = Date.now() - remuxStartedAt;
              if (remuxedSize <= MAX_INSTANT_PATCH_BYTES) {
                patchSource = {
                  path: remuxedPath,
                  filename: `${source.filename.replace(/\.[^.]+$/, '')}.mp4`,
                  size: remuxedSize,
                };
              }
            } catch (remuxErr) {
              signal.throwIfAborted();
              remuxMs = Date.now() - remuxStartedAt;
              console.warn(
                JSON.stringify({
                  event: 'remux_faststart_skipped',
                  job_id: job.id,
                  detail:
                    remuxErr instanceof Error
                      ? remuxErr.message.slice(0, 200)
                      : String(remuxErr).slice(0, 200),
                }),
              );
            }
          }
        }
        patched = await provider.instantPatch(
          patchSource,
          hooks,
          job.patch_method || 'orion',
        );
      }

      if (patched) {
        usedInstantPatch = true;
        response = patched;
      } else {
        response = await provider.standard(
          source,
          hooks,
          job.patch_method || 'orion',
        );
      }
    }
    const providerMs = Date.now() - providerStartedAt;
    const receiveStartedAt = Date.now();
    const outputPath = join(dir, 'output.mp4');
    const outputStream = createWriteStream(outputPath, {
      flags: 'wx',
      mode: 0o600,
      highWaterMark: 1024 * 1024,
    });
    let outputStreamError: unknown;
    outputStream.on('error', (err) => {
      outputStreamError = err;
    });
    let bytes: number;
    try {
      bytes = await storeOutput(
        response,
        outputKey,
        signal,
        async (received_bytes) => {
          await updateJob(db, job.id, {
            provider_stage: 'receiving',
            progress: { received_bytes },
          });
        },
        async (chunk) => {
          if (outputStreamError) throw outputStreamError;
          if (!outputStream.write(chunk))
            await once(outputStream, 'drain', { signal });
        },
      );
      if (outputStreamError) throw outputStreamError;
      outputStream.end();
      await once(outputStream, 'finish', { signal });
    } catch (err) {
      outputStream.destroy();
      throw err;
    }
    const receiveMs = Date.now() - receiveStartedAt;
    await updateJob(db, job.id, { provider_stage: 'verifying' });
    outputValidationStarted = true;
    const verifyStartedAt = Date.now();
    const output = await inspectProviderMedia(outputPath, signal);
    const verifyMs = Date.now() - verifyStartedAt;
    await db.query('begin');
    try {
      const result = await db.query(
        "update video_jobs set status='completed',provider_stage='completed',output_object_key=$3,output_size_bytes=$4,output_metadata=$5,completed_at=now(),lease_expires_at=null where id=$1 and worker_id=$2 and status='processing' and not cancel_requested returning id",
        [job.id, workerId, outputKey, bytes, output],
      );
      if (!result.rowCount) throw new AppError('CANCELLED', 'Cancelled');
      await db.query(
        "update usage_counters set completed_jobs=completed_jobs+1,processed_bytes=processed_bytes+$2 where user_id=$1 and usage_date=($3::timestamptz at time zone 'UTC')::date",
        [job.user_id, bytes, job.created_at],
      );
      await db.query(
        "insert into job_events(job_id,event_type,metadata) values($1,'patcher_success',$2)",
        [job.id, { output_bytes: bytes, validated: true }],
      );
      await db.query('commit');
      console.log(
        JSON.stringify({
          event: 'job_completed',
          job_id: job.id,
          use_encoder: job.use_encoder,
          ...(encoderServer ? { encoder_server: encoderServer } : {}),
          ...providerTimings,
          oversized,
          used_instant_patch: usedInstantPatch,
          remux_ms: remuxMs,
          audio_remux_ms: audioRemuxMs,
          input_bytes: Number(job.input_size_bytes),
          output_bytes: bytes,
          download_ms: downloadMs,
          local_encode_ms: localEncodeMs,
          provider_ms: providerMs,
          receive_ms: receiveMs,
          verify_ms: verifyMs,
          total_ms: Date.now() - jobStartedAt,
        }),
      );
    } catch (e) {
      await db.query('rollback');
      throw e;
    }
  } catch (e) {
    await remove(outputKey).catch(() => {});
    const invalidOutput =
      outputValidationStarted &&
      e instanceof AppError &&
      e.code === 'INVALID_MEDIA';
    const code = invalidOutput
      ? 'OUTPUT_INVALID'
      : completionStarted
        ? 'COMPLETION_UNKNOWN'
        : e instanceof AppError
          ? e.code
          : 'PROCESSING_FAILED';
    await db
      .query(
        "update video_jobs set status=case when cancel_requested then 'cancelled' else 'failed' end,error_code=case when cancel_requested then null else $3 end,error_message=case when cancel_requested then null else $4 end,lease_expires_at=null where id=$1 and worker_id=$2 and status='processing'",
        [
          job.id,
          workerId,
          code,
          invalidOutput
            ? 'TikQuick returned a video that failed playback validation. The result has been withheld.'
            : completionStarted
              ? 'Completion was interrupted or the result could not be validated. Submit a new job to try again.'
              : e instanceof AppError
                ? e.message
                : 'The video could not be processed. Please try a new upload.',
        ],
      )
      .catch(() => {});
    console.error(
      JSON.stringify({
        event: 'job_failed',
        job_id: job.id,
        code,
        ...(encoderServer ? { encoder_server: encoderServer } : {}),
        ...providerTimings,
        error_name: e instanceof Error ? e.name : typeof e,
        error_detail: e instanceof Error ? e.message.slice(0, 240) : undefined,
      }),
    );
  } finally {
    clearInterval(heartbeat);
    db.off('error', disconnected);
    active = undefined;
    await rm(dir, { recursive: true, force: true });
    await db
      .query('select pg_advisory_unlock(hashtextextended($1,17))', [job.id])
      .catch(() => {});
  }
}
async function cleanup(db: PoolClient) {
  const rows = await db.query(
    "select id,user_id,source_object_key,pending_object_key,output_object_key from video_jobs where status='deleting' or expires_at<now() or (status='processing' and cancel_requested and lease_expires_at<now()) order by created_at limit 20",
  );
  for (const row of rows.rows) {
    const lock = await db.query(
      'select pg_try_advisory_lock(hashtextextended($1,17)) as ok',
      [row.id],
    );
    if (!lock.rows[0].ok) continue;
    try {
      await Promise.all(
        [
          row.source_object_key,
          row.pending_object_key,
          row.output_object_key || `output/${row.user_id}/${row.id}.mp4`,
        ].map((k) => remove(k)),
      );
      await db.query('delete from video_jobs where id=$1', [row.id]);
    } finally {
      await db.query('select pg_advisory_unlock(hashtextextended($1,17))', [
        row.id,
      ]);
    }
  }
  await db.query(
    "delete from api_rate_limits where window_start<now()-interval '1 day'",
  );
}
let lastCleanup = 0;
while (!stop.signal.aborted) {
  let db: PoolClient | undefined;
  let processedJob = false;
  try {
    db = await workerPool.connect();
    dbHealthy = true;
    if (Date.now() - lastCleanup > 60000) {
      await cleanup(db);
      lastCleanup = Date.now();
    }
    // One deployment-wide provider slot. More replicas are safe standbys.
    const slot = await db.query('select pg_try_advisory_lock(734211,1) as ok');
    if (slot.rows[0].ok) {
      try {
        const job = await claim(db);
        if (job) {
          await processJob(db, job);
          processedJob = true;
        }
      } finally {
        await db.query('select pg_advisory_unlock(734211,1)');
      }
    }
  } catch {
    dbHealthy = false;
    console.error(JSON.stringify({ event: 'worker_cycle_failed' }));
  } finally {
    if (db) {
      await db.query('select pg_advisory_unlock_all()').catch(() => {});
      db.release();
    }
  }
  if (!processedJob || !dbHealthy)
    await delay(1000, undefined, { signal: stop.signal }).catch(() => {});
}
server.close();
await workerPool.end();
