import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { stat } from 'node:fs/promises';
import { z } from 'zod';
import { AppError, type MediaMetadata } from '@tikquick/shared';
const exec = promisify(execFile);

export function parseFfmpegProgressPercent(
  line: string,
  durationSeconds: number,
): number | undefined {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0)
    return undefined;
  const trimmed = line.trim();
  let seconds: number | undefined;
  if (trimmed.startsWith('out_time_us=')) {
    const us = Number(trimmed.slice('out_time_us='.length));
    if (Number.isFinite(us) && us >= 0) seconds = us / 1_000_000;
  } else if (trimmed.startsWith('out_time_ms=')) {
    // ffmpeg reports out_time_ms in microseconds despite the key name.
    const us = Number(trimmed.slice('out_time_ms='.length));
    if (Number.isFinite(us) && us >= 0) seconds = us / 1_000_000;
  }
  if (seconds === undefined) return undefined;
  return Math.max(
    0,
    Math.min(99, Math.round((seconds / durationSeconds) * 100)),
  );
}

function runFfmpegCompress(
  args: string[],
  durationSeconds: number,
  signal: AbortSignal,
  onProgress?: (percent: number) => Promise<void> | void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? new DOMException('Aborted', 'AbortError'));
      return;
    }
    const child = spawn(process.env.FFMPEG_PATH || 'ffmpeg', args, {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let settled = false;
    let stdoutBuf = '';
    let stderrTail = '';
    let lastPercent = -1;
    let lastReportAt = 0;
    let progressChain = Promise.resolve();

    const finish = (err?: unknown) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      if (err) reject(err);
      else resolve();
    };

    const killChild = () => {
      try {
        child.kill('SIGTERM');
      } catch {
        /* ignore */
      }
      setTimeout(() => {
        if (child.exitCode === null && !child.killed) {
          try {
            child.kill('SIGKILL');
          } catch {
            /* ignore */
          }
        }
      }, 5000).unref();
    };

    const onAbort = () => {
      killChild();
      finish(signal.reason ?? new DOMException('Aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(
      () => {
        killChild();
        finish(
          new AppError(
            'ENCODING_TIMEOUT',
            'Re-encoding timed out. Please export a smaller or shorter video and try again.',
          ),
        );
      },
      45 * 60 * 1000,
    );
    timer.unref();

    child.stdout?.on('data', (chunk: Buffer) => {
      if (!onProgress) return;
      stdoutBuf += chunk.toString('utf8');
      let newlineIndex: number;
      while ((newlineIndex = stdoutBuf.indexOf('\n')) !== -1) {
        const line = stdoutBuf.slice(0, newlineIndex);
        stdoutBuf = stdoutBuf.slice(newlineIndex + 1);
        const percent = parseFfmpegProgressPercent(line, durationSeconds);
        const now = Date.now();
        if (
          percent !== undefined &&
          percent !== lastPercent &&
          now - lastReportAt >= 1500
        ) {
          lastPercent = percent;
          lastReportAt = now;
          progressChain = progressChain
            .then(() => onProgress(percent))
            .catch(() => {});
        }
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString('utf8')).slice(-4096);
    });

    child.on('error', (err) => {
      if (signal.aborted) {
        finish(signal.reason ?? err);
        return;
      }
      finish(
        new AppError(
          'ENCODING_FAILED',
          'The video could not be re-encoded. Please try a new upload.',
        ),
      );
    });

    child.on('close', (code) => {
      void progressChain.finally(() => {
        if (signal.aborted) {
          finish(signal.reason ?? new DOMException('Aborted', 'AbortError'));
          return;
        }
        if (code === 0) {
          finish();
          return;
        }
        const detail = stderrTail.trim().slice(-240);
        if (detail)
          console.error(
            JSON.stringify({
              event: 'ffmpeg_compress_failed',
              exit_code: code,
              detail,
            }),
          );
        finish(
          new AppError(
            'ENCODING_FAILED',
            'The video could not be re-encoded. Please export a smaller MP4 or MOV file and try again.',
          ),
        );
      });
    });
  });
}

export function needsStereoAacAudio(metadata: MediaMetadata): boolean {
  const audio = metadata.streams.find((s) => s.codec_type === 'audio');
  if (!audio) return true;
  if (audio.codec_name !== 'aac' || audio.channels !== 2) return true;
  if (audio.profile && !/\blc\b/i.test(audio.profile)) return true;
  return false;
}

export async function ensureStereoAacAudio(
  source: string,
  output: string,
  hasAudio: boolean,
  duration: number,
  signal: AbortSignal,
): Promise<number> {
  const args = hasAudio
    ? [
        '-y',
        '-v',
        'error',
        '-protocol_whitelist',
        'file,pipe',
        '-i',
        source,
        '-map',
        '0:v:0',
        '-map',
        '0:a:0',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-profile:a',
        'aac_low',
        '-ac',
        '2',
        '-ar',
        '48000',
        '-b:a',
        '192k',
        '-movflags',
        '+faststart',
        '-f',
        'mp4',
        output,
      ]
    : [
        '-y',
        '-v',
        'error',
        '-protocol_whitelist',
        'file,pipe',
        '-i',
        source,
        '-f',
        'lavfi',
        '-t',
        String(Math.max(0.1, duration)),
        '-i',
        'anullsrc=channel_layout=stereo:sample_rate=48000',
        '-map',
        '0:v:0',
        '-map',
        '1:a:0',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-profile:a',
        'aac_low',
        '-ac',
        '2',
        '-ar',
        '48000',
        '-b:a',
        '128k',
        '-shortest',
        '-movflags',
        '+faststart',
        '-f',
        'mp4',
        output,
      ];
  await exec(process.env.FFMPEG_PATH || 'ffmpeg', args, {
    signal,
    timeout: 5 * 60 * 1000,
    maxBuffer: 1024 * 1024,
  });
  return (await stat(output)).size;
}

export async function remuxFaststartMp4(
  source: string,
  output: string,
  signal: AbortSignal,
): Promise<number> {
  await exec(
    process.env.FFMPEG_PATH || 'ffmpeg',
    [
      '-y',
      '-v',
      'error',
      '-protocol_whitelist',
      'file,pipe',
      '-i',
      source,
      '-map',
      '0:v:0',
      '-map',
      '0:a:0?',
      '-c',
      'copy',
      '-movflags',
      '+faststart',
      '-f',
      'mp4',
      output,
    ],
    { signal, timeout: 5 * 60 * 1000, maxBuffer: 1024 * 1024 },
  );
  return (await stat(output)).size;
}

export async function compressToLimit(
  source: string,
  output: string,
  duration: number,
  limit: number,
  signal: AbortSignal,
  onProgress?: (percent: number) => Promise<void> | void,
) {
  let bitrate = Math.floor((limit * 0.92 * 8) / duration - 128000);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (bitrate < 10000)
      throw new AppError(
        'ENCODING_LIMIT',
        `This video is too long to compress within ${limit / 1_000_000} MB. Please export a shorter video.`,
      );
    await runFfmpegCompress(
      [
        '-y',
        '-v',
        'error',
        '-nostats',
        '-progress',
        'pipe:1',
        '-protocol_whitelist',
        'file,pipe',
        '-i',
        source,
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-c:v',
        'libx264',
        '-preset',
        'superfast',
        '-b:v',
        String(bitrate),
        '-maxrate',
        String(bitrate),
        '-bufsize',
        String(bitrate * 2),
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        '-movflags',
        '+faststart',
        output,
      ],
      duration,
      signal,
      onProgress,
    );
    const size = (await stat(output)).size;
    if (size <= limit) return size;
    bitrate = Math.floor(((bitrate * limit) / size) * 0.85);
  }
  throw new AppError(
    'ENCODING_LIMIT',
    `The video could not be compressed within ${limit / 1_000_000} MB. Please export a smaller file.`,
  );
}
const probeSchema = z.object({
  format: z.object({
    format_name: z.string(),
    duration: z.coerce.number().positive(),
  }),
  streams: z.array(
    z.object({
      codec_type: z.string(),
      codec_name: z.string().optional(),
      profile: z.string().optional(),
      width: z.number().optional(),
      height: z.number().optional(),
      sample_rate: z.string().optional(),
      channels: z.number().int().positive().optional(),
      avg_frame_rate: z.string().optional(),
      r_frame_rate: z.string().optional(),
    }),
  ),
});
export function validateProbe(
  value: unknown,
  providerHeader = false,
): MediaMetadata {
  if (providerHeader && value && typeof value === 'object') {
    const raw = value as {
      format?: { duration?: unknown };
      streams?: {
        codec_type?: string;
        codec_name?: string;
        duration?: unknown;
      }[];
    };
    const duration = Number(raw.format?.duration);
    const video = raw.streams?.find((s) => s.codec_type === 'video');
    const trackDuration = Number(video?.duration);
    if (
      duration < 0 &&
      duration >= -0.001 &&
      video?.codec_name === 'h264' &&
      Number.isFinite(trackDuration) &&
      trackDuration > 0
    ) {
      value = { ...raw, format: { ...raw.format, duration: trackDuration } };
    }
  }
  const parsed = probeSchema.safeParse(value);
  if (
    !parsed.success ||
    !parsed.data.format.format_name
      .split(',')
      .some((v) => ['mov', 'mp4'].includes(v)) ||
    !parsed.data.streams.some(
      (s) =>
        s.codec_type === 'video' && (s.width || 0) > 0 && (s.height || 0) > 0,
    )
  )
    throw new AppError(
      'INVALID_MEDIA',
      'The file is not a valid MP4 or MOV video.',
    );
  return {
    duration: parsed.data.format.duration,
    format: parsed.data.format.format_name,
    streams: parsed.data.streams,
  };
}
export function unsupportedTwoChannelAudioFilters(
  stderr: string,
  streams: MediaMetadata['streams'],
): string[] {
  if (
    !/Input channel layout '2 channels \([^)]+\)' is not supported/.test(stderr)
  )
    return [];
  return streams
    .filter((stream) => stream.codec_type === 'audio')
    .flatMap((_stream, index) => [
      `-filter:a:${index}`,
      'channelmap=map=0|1:channel_layout=stereo',
    ]);
}

export function parseFfmpegFrameCount(output: string): number | undefined {
  let frames: number | undefined;
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('frame=')) {
      const value = Number(trimmed.slice('frame='.length).trim());
      if (Number.isSafeInteger(value) && value > 0) frames = value;
    }
  }
  return frames;
}

export type DecodeMediaOptions = {
  keyFramesOnly?: boolean;
  seekFromEndSeconds?: number;
};

export async function decodeMedia(
  path: string,
  metadata: MediaMetadata,
  signal: AbortSignal,
  providerHeader = false,
  options: DecodeMediaOptions = {},
): Promise<number | undefined> {
  const inputFlags: string[] = ['-skip_loop_filter', 'all'];
  if (options.keyFramesOnly) {
    inputFlags.push('-skip_frame', 'nokey');
  }
  if (
    options.seekFromEndSeconds !== undefined &&
    Number.isFinite(options.seekFromEndSeconds) &&
    options.seekFromEndSeconds > 0
  ) {
    inputFlags.push('-sseof', `-${options.seekFromEndSeconds}`);
  }
  const decode = (audioFilters: string[] = []) =>
    exec(
      process.env.FFMPEG_PATH || 'ffmpeg',
      [
        '-v',
        'error',
        '-xerror',
        '-nostats',
        '-protocol_whitelist',
        'file,pipe',
        ...inputFlags,
        '-i',
        path,
        '-map',
        '0:v:0',
        '-map',
        '0:a?',
        ...audioFilters,
        '-fps_mode',
        'passthrough',
        '-progress',
        'pipe:1',
        '-f',
        'null',
        '-',
      ],
      { signal, timeout: 15 * 60 * 1000, maxBuffer: 4 * 1024 * 1024 },
    );
  try {
    let result: { stdout: string; stderr: string };
    try {
      result = await decode();
    } catch (error) {
      signal.throwIfAborted();
      const stderr = (error as { stderr?: string }).stderr ?? '';
      const filters = providerHeader
        ? unsupportedTwoChannelAudioFilters(stderr, metadata.streams)
        : [];
      // Some patched AAC streams decode to exotic 2-channel layouts such as
      // SL+SR or LFE+LFE2 (even when container metadata reports 1 channel).
      // Map both channels for the null sink only, then require a complete strict decode.
      if (!filters.length) throw error;
      result = await decode(filters);
    }
    return parseFfmpegFrameCount(result.stdout);
  } catch (e) {
    signal.throwIfAborted();
    if (e instanceof AppError) throw e;
    if (providerHeader) {
      const stderr = ((e as { stderr?: string }).stderr ?? '')
        .trim()
        .slice(-240);
      if (stderr)
        console.error(
          JSON.stringify({ event: 'provider_media_invalid', detail: stderr }),
        );
    }
    throw new AppError(
      'INVALID_MEDIA',
      'Media validation failed. The file must contain a playable video.',
    );
  }
}

export async function inspectMedia(
  path: string,
  signal: AbortSignal,
  fullDecode = false,
  providerHeader = false,
) {
  let metadata: MediaMetadata;
  try {
    const result = await exec(
      process.env.FFPROBE_PATH || 'ffprobe',
      [
        '-v',
        'error',
        '-protocol_whitelist',
        'file,pipe',
        '-show_format',
        '-show_streams',
        '-of',
        'json',
        path,
      ],
      { signal, timeout: 60000, maxBuffer: 1024 * 1024 },
    );
    metadata = validateProbe(JSON.parse(result.stdout), providerHeader);
  } catch (e) {
    signal.throwIfAborted();
    if (e instanceof AppError) throw e;
    if (providerHeader) {
      const stderr = ((e as { stderr?: string }).stderr ?? '')
        .trim()
        .slice(-240);
      if (stderr)
        console.error(
          JSON.stringify({ event: 'provider_media_invalid', detail: stderr }),
        );
    }
    throw new AppError(
      'INVALID_MEDIA',
      'Media validation failed. The file must contain a playable video.',
    );
  }
  if (fullDecode) await decodeMedia(path, metadata, signal, providerHeader);
  return metadata;
}
