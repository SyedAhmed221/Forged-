import { createReadStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { AppError, byteRanges, ENCODER_MAX_BYTES } from '@tikquick/shared';

export const MAX_INSTANT_PATCH_BYTES = 400 * 1024 * 1024;
export const MAX_INSTANT_PATCH_PREFIX_BYTES = 64 * 1024 * 1024;

type TopLevelBox = {
  type: string;
  start: number;
  data: number;
  size: number;
  end: number;
};

export type FaststartPrefix = {
  prefix: Buffer<ArrayBuffer>;
  payloadStart: number;
  payloadSize: number;
  fileSize: number;
};

export async function extractFaststartPrefix(
  filePath: string,
  fileSize: number,
): Promise<FaststartPrefix | undefined> {
  if (
    !Number.isSafeInteger(fileSize) ||
    fileSize <= 16 ||
    fileSize > MAX_INSTANT_PATCH_BYTES
  )
    return undefined;
  const fh = await open(filePath, 'r');
  try {
    const header = Buffer.alloc(16);
    const boxes: TopLevelBox[] = [];
    let pos = 0;
    while (pos < fileSize) {
      if (boxes.length >= 512 || fileSize - pos < 8) return undefined;
      const toRead = Math.min(16, fileSize - pos);
      const { bytesRead } = await fh.read(header, 0, toRead, pos);
      if (bytesRead < 8) return undefined;
      const size32 = header.readUInt32BE(0);
      const type = header.subarray(4, 8).toString('ascii');
      let boxHeader = 8;
      let size: number;
      if (size32 === 1) {
        if (bytesRead < 16) return undefined;
        boxHeader = 16;
        size = Number(header.readBigUInt64BE(8));
      } else if (size32 === 0) {
        size = fileSize - pos;
      } else {
        size = size32;
      }
      if (
        !Number.isSafeInteger(size) ||
        size < boxHeader ||
        pos + size > fileSize
      )
        return undefined;
      boxes.push({
        type,
        start: pos,
        data: pos + boxHeader,
        size,
        end: pos + size,
      });
      pos += size;
    }
    if (boxes[0]?.type !== 'ftyp') return undefined;
    if (boxes.some((b) => ['moof', 'mfra', 'sidx'].includes(b.type)))
      return undefined;
    const moovs = boxes.filter((b) => b.type === 'moov');
    const mdats = boxes.filter((b) => b.type === 'mdat');
    if (moovs.length !== 1 || mdats.length !== 1) return undefined;
    const moov = moovs[0];
    const mdat = mdats[0];
    if (moov.end > mdat.start || mdat.end !== fileSize) return undefined;
    if (
      moov.size > MAX_INSTANT_PATCH_PREFIX_BYTES ||
      mdat.data > MAX_INSTANT_PATCH_PREFIX_BYTES ||
      mdat.data >= fileSize
    )
      return undefined;

    const prefix = Buffer.alloc(mdat.data);
    let offset = 0;
    while (offset < mdat.data) {
      const { bytesRead } = await fh.read(
        prefix,
        offset,
        mdat.data - offset,
        offset,
      );
      if (!bytesRead) return undefined;
      offset += bytesRead;
    }

    // Reject fragmented MP4s that contain an mvex box inside moov.
    let childPos = moov.data;
    let childCount = 0;
    while (childPos < moov.end) {
      if (childCount++ >= 512 || moov.end - childPos < 8) return undefined;
      const childSize32 = prefix.readUInt32BE(childPos);
      const childType = prefix.subarray(childPos + 4, childPos + 8).toString('ascii');
      const childHeader = childSize32 === 1 ? 16 : 8;
      const childSize =
        childSize32 === 1
          ? childPos + 16 <= moov.end
            ? Number(prefix.readBigUInt64BE(childPos + 8))
            : -1
          : childSize32;
      if (
        !Number.isSafeInteger(childSize) ||
        childSize < childHeader ||
        childPos + childSize > moov.end
      )
        return undefined;
      if (childType === 'mvex') return undefined;
      childPos += childSize;
    }

    return {
      prefix,
      payloadStart: mdat.data,
      payloadSize: fileSize - mdat.data,
      fileSize,
    };
  } finally {
    await fh.close();
  }
}

const hosts = {
  passport: ['tikquick.online', 'api.tikqcapi.site'],
  ps: ['byte.tikqcapi.site', 'ps.tikquick.online', 'tqps.mikeden.site'],
  encoder: [
    'encoder.tikquick.online',
    'vapi.tikqcapi.site',
    'vapi2.tikqcapi.site',
  ],
};
const defaultEncoders = [
  'https://vapi.tikqcapi.site',
  'https://vapi2.tikqcapi.site',
];
function encoderServerParam(origin: string): 'vapi2' | undefined {
  return new URL(origin).hostname === 'vapi2.tikqcapi.site'
    ? 'vapi2'
    : undefined;
}
const loadSchema = z.object({
  load: z.coerce.number().finite().nonnegative(),
});
export function approvedBase(value: string, kind: keyof typeof hosts) {
  const u = new URL(value);
  if (
    u.protocol !== 'https:' ||
    !hosts[kind].includes(u.hostname) ||
    u.port ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== '/'
  )
    throw new AppError('PROVIDER_CONFIG', 'Unapproved provider origin', 500);
  return u.origin;
}
export function parseOTU(value: unknown, now = Date.now()) {
  const parsed = z
    .object({
      token: z.string().min(1),
      user_id: z.string().min(1),
      expires_at: z.string().min(1),
    })
    .safeParse(value);
  if (!parsed.success) throw new ProviderError('PROVIDER_RESPONSE');
  const token = parsed.data;
  // The contract shows a timestamp without a timezone. Never interpret it in the host timezone.
  // Default UTC is configurable pending provider confirmation; mint immediately regardless.
  const raw = token.expires_at.replace(' ', 'T');
  const expires = Date.parse(
    /[Zz]$|[+-]\d{2}:?\d{2}$/.test(raw)
      ? raw
      : raw + (process.env.TIKQUICK_TOKEN_TIMEZONE_OFFSET || 'Z'),
  );
  if (!Number.isFinite(expires) || expires <= now + 5000)
    throw new AppError(
      'TOKEN_EXPIRED',
      'Provider issued an expired or invalid token',
      502,
    );
  return token;
}
export class ProviderError extends AppError {
  constructor(
    code: string,
    public retryable = false,
  ) {
    super(
      code,
      'The processing provider could not complete this operation.',
      502,
    );
  }
}
export type ProviderProgress = {
  stage: string;
  uploaded_bytes?: number;
  total_bytes?: number;
  encoder_percent?: number;
  encoder_event?: string;
  provider_job_id?: string;
};
export type ProviderTimings = {
  encoder_server?: string;
  encoder_init_ms?: number;
  encoder_upload_ms?: number;
  encoder_render_ms?: number;
  instant_patch_ms?: number;
  ps_init_ms?: number;
  ps_upload_ms?: number;
  ps_complete_wait_ms?: number;
};
export type Source = { path: string; filename: string; size: number };
export type Hooks = {
  signal: AbortSignal;
  progress: (value: ProviderProgress) => Promise<void>;
  beforeComplete: () => Promise<void>;
  onEncoderSelected?: (origin: string) => void;
  onTimings?: (timings: ProviderTimings) => void;
};
type Session = { job_id: string; job_otu: string };
export function encoderOutputId(
  encoded: string,
  origin = 'https://vapi.tikqcapi.site',
) {
  if (encoded.length > 2048 || !/^[-A-Za-z0-9+/]+={0,2}$/.test(encoded))
    throw new ProviderError('ENCODER_OUTPUT_URL');
  let url: URL;
  try {
    url = new URL(Buffer.from(encoded, 'base64').toString('utf8'));
  } catch {
    throw new ProviderError('ENCODER_OUTPUT_URL');
  }
  const match =
    /^\/out\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.mp4$/i.exec(
      url.pathname,
    );
  if (
    url.origin !== approvedBase(origin, 'encoder') ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !match
  )
    throw new ProviderError('ENCODER_OUTPUT_URL');
  return match[1];
}
export async function* sseEvents(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader(),
    decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      if (buffer.length > 65536) throw new ProviderError('SSE_FRAME_TOO_LARGE');
      let match: RegExpExecArray | null;
      while ((match = /\r?\n\r?\n/.exec(buffer))) {
        const frame = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);
        const data = frame
          .split(/\r?\n/)
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim())
          .join('\n');
        try {
          const parsed = JSON.parse(data);
          if (parsed && typeof parsed.event === 'string')
            yield parsed as {
              event: string;
              percent?: number;
              output_url_base64?: string;
            };
        } catch {
          /* Provider permits malformed frames to be ignored. */
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
type Config = {
  key: string;
  passport?: string;
  ps?: string;
  encoder?: string;
  encoders?: string[];
  chunkBytes?: number;
  concurrency?: number;
  attempts?: number;
  retryBaseMs?: number;
  fetch?: typeof fetch;
};
const sessionSchema = z.object({
  job_id: z.string().min(1),
  job_otu: z.string().min(1),
});
export class TikQuick {
  readonly passport: string;
  readonly ps: string;
  readonly encoder: string;
  readonly encoders: string[];
  private fetcher: typeof fetch;
  private chunkBytes: number;
  private concurrency: number;
  private attempts: number;
  private retryBase: number;
  constructor(private config: Config) {
    this.passport = approvedBase(
      config.passport || 'https://api.tikqcapi.site',
      'passport',
    );
    this.ps = approvedBase(config.ps || 'https://byte.tikqcapi.site', 'ps');
    const configuredEncoders = config.encoders?.filter(Boolean);
    if (configuredEncoders && configuredEncoders.length > 0) {
      this.encoders = Array.from(
        new Set(configuredEncoders.map((u) => approvedBase(u, 'encoder'))),
      );
    } else if (config.encoder) {
      const primary = approvedBase(config.encoder, 'encoder');
      this.encoders = defaultEncoders.includes(primary)
        ? [primary, ...defaultEncoders.filter((u) => u !== primary)]
        : [primary];
    } else {
      this.encoders = [...defaultEncoders];
    }
    this.encoder = this.encoders[0];
    this.fetcher = config.fetch || fetch;
    this.chunkBytes = config.chunkBytes ?? 20971520;
    this.concurrency = config.concurrency ?? 2;
    this.attempts = config.attempts ?? 5;
    this.retryBase = config.retryBaseMs ?? 600;
    if (
      !config.key ||
      !Number.isInteger(this.chunkBytes) ||
      this.chunkBytes < 1 ||
      this.chunkBytes > 20971520 ||
      !Number.isInteger(this.concurrency) ||
      this.concurrency < 1 ||
      this.concurrency > 4 ||
      !Number.isInteger(this.attempts) ||
      this.attempts < 1 ||
      this.attempts > 5 ||
      !Number.isFinite(this.retryBase) ||
      this.retryBase < 0
    )
      throw new AppError(
        'PROVIDER_CONFIG',
        'Invalid provider configuration',
        500,
      );
  }
  private async request(
    base: string,
    path: string,
    query: Record<string, string>,
    init: RequestInit,
    signal: AbortSignal,
    timeout = 120000,
  ) {
    const url = new URL(path, base);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    try {
      const res = await this.fetcher(url, {
        ...init,
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]),
      });
      if (!res.ok) {
        await res.body?.cancel();
        throw new ProviderError(
          `PROVIDER_HTTP_${res.status}`,
          res.status === 408 || res.status === 429 || res.status >= 500,
        );
      }
      return res;
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      signal.throwIfAborted();
      throw new ProviderError('PROVIDER_CONNECTION', true);
    }
  }
  private async withRetries<T>(
    signal: AbortSignal,
    fn: () => Promise<T>,
  ): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await fn();
      } catch (e) {
        if (
          !(e instanceof ProviderError) ||
          !e.retryable ||
          attempt >= this.attempts
        )
          throw e;
        await delay(
          this.retryBase * 2 ** (attempt - 1) * (0.75 + Math.random() * 0.5),
          undefined,
          { signal },
        );
      }
    }
  }
  private async json(
    base: string,
    path: string,
    query: Record<string, string>,
    init: RequestInit,
    h: Hooks,
  ) {
    return this.withRetries(h.signal, async () => {
      const r = await this.request(base, path, query, init, h.signal);
      const text = await r.text();
      if (text.length > 65536) throw new ProviderError('PROVIDER_RESPONSE');
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new ProviderError('PROVIDER_RESPONSE');
      }
    });
  }
  private parseResponse<T>(schema: z.ZodType<T>, value: unknown): T {
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new ProviderError('PROVIDER_RESPONSE');
    return parsed.data;
  }
  private async init(
    filename: string,
    size: number,
    total: number,
    h: Hooks,
    method: 'orion' | 'luna' = 'orion',
  ): Promise<Session> {
    await h.progress({ stage: 'connecting' });
    const token = parseOTU(
      await this.json(
        this.passport,
        '/passport/api/thirdparty/genotu',
        { key: this.config.key },
        { method: 'GET' },
        h,
      ),
    );
    const session = this.parseResponse(
      sessionSchema,
      await this.json(
        this.ps,
        '/api/upload/init',
        {
          auth_userid: token.user_id,
          auth_token: token.token,
          selectmethod: method,
        },
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            filename,
            total_size: size,
            total_chunks: total,
          }),
        },
        h,
      ),
    );
    await h.progress({ stage: 'connecting', provider_job_id: session.job_id });
    return session;
  }
  private async chunks(
    source: Source,
    base: string,
    path: (i: number) => string,
    query: (i: number) => Record<string, string>,
    chunkSize: number,
    first: number,
    h: Hooks,
    concurrency = this.concurrency,
  ) {
    const file = await open(source.path, 'r');
    const ranges = byteRanges(source.size, chunkSize, first);
    let cursor = 0,
      committed = 0,
      lastProgressAt = 0;
    const abort = new AbortController();
    const signal = AbortSignal.any([h.signal, abort.signal]);
    let progress = Promise.resolve();
    try {
      const results = await Promise.allSettled(
        Array.from({ length: concurrency }, async () => {
          try {
            while (cursor < ranges.length) {
              signal.throwIfAborted();
              const r = ranges[cursor++];
              const bytes = Buffer.alloc(r.end - r.start);
              let offset = 0;
              while (offset < bytes.length) {
                const read = await file.read(
                  bytes,
                  offset,
                  bytes.length - offset,
                  r.start + offset,
                );
                if (!read.bytesRead)
                  throw new ProviderError('SOURCE_TRUNCATED');
                offset += read.bytesRead;
              }
              for (let attempt = 1; ; attempt++) {
                try {
                  const response = await this.request(
                    base,
                    path(r.index),
                    query(r.index),
                    {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/octet-stream' },
                      body: bytes,
                    },
                    signal,
                  );
                  await response.body?.cancel();
                  break;
                } catch (e) {
                  if (
                    !(e instanceof ProviderError) ||
                    !e.retryable ||
                    attempt >= this.attempts
                  )
                    throw e;
                  await delay(
                    this.retryBase *
                      2 ** (attempt - 1) *
                      (0.75 + Math.random() * 0.5),
                    undefined,
                    { signal },
                  );
                }
              }
              committed += bytes.length;
              const count = committed;
              const now = Date.now();
              if (count >= source.size || now - lastProgressAt >= 1500) {
                lastProgressAt = now;
                progress = progress.then(() =>
                  h.progress({
                    stage: 'sending',
                    uploaded_bytes: count,
                    total_bytes: source.size,
                  }),
                );
              }
            }
          } catch (e) {
            abort.abort();
            throw e;
          }
        }),
      );
      const failures = results.filter(
        (r): r is PromiseRejectedResult => r.status === 'rejected',
      );
      if (failures.length) {
        const primary =
          failures.find((r) => r.reason instanceof ProviderError) ??
          failures.find(
            (r) =>
              !(r.reason instanceof Error && r.reason.name === 'AbortError'),
          ) ??
          failures[0];
        throw primary.reason;
      }
      await progress;
    } finally {
      await progress.catch(() => {});
      await file.close();
    }
  }
  private async complete(
    session: Session,
    h: Hooks,
    encId?: string,
    encServe?: string,
  ) {
    await h.progress({ stage: 'patching' });
    await h.beforeComplete();
    // Exactly once per local attempt. Neither transient errors nor partial bodies are retried.
    const response = await this.request(
      this.ps,
      '/api/upload/complete',
      {
        ...session,
        ...(encId ? { enc_id: encId } : {}),
        ...(encId && encServe ? { enc_serve: encServe } : {}),
      },
      { method: encId ? 'GET' : 'POST' },
      h.signal,
      30 * 60 * 1000,
    );
    if (
      !response.body ||
      /json|text\/html/i.test(response.headers.get('content-type') || '')
    ) {
      await response.body?.cancel();
      throw new ProviderError('PROVIDER_NOT_VIDEO');
    }
    await h.progress({ stage: 'receiving' });
    return response;
  }
  async instantPatch(
    source: Source,
    h: Hooks,
    method: 'orion' | 'luna' = 'orion',
  ): Promise<Response | null> {
    const layout = await extractFaststartPrefix(source.path, source.size);
    if (!layout) return null;
    const timings: ProviderTimings = {};
    const patchStartedAt = Date.now();
    await h.progress({ stage: 'patching' });
    const patchSchema = z.object({
      patched_prefix_b64: z.string().min(1),
      patched_prefix_size: z.number().int().positive(),
      client_prefix_size: z.number().int().positive(),
      ghost_sample_hex: z.string().regex(/^(?:[0-9a-f]{2})*$/i),
      ghost_offset: z.number().int().nonnegative(),
      final_size: z.number().int().positive(),
    });
    for (let attempt = 1; attempt <= 2; attempt++) {
      const token = parseOTU(
        await this.json(
          this.passport,
          '/passport/api/thirdparty/genotu',
          { key: this.config.key },
          { method: 'GET' },
          h,
        ),
      );
      const url = new URL('/api/v2/patch', this.ps);
      url.searchParams.set('auth_userid', token.user_id);
      url.searchParams.set('auth_token', token.token);
      url.searchParams.set('selectmethod', method);
      let res: Response;
      try {
        res = await this.fetcher(url, {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Original-File-Size': String(source.size),
          },
          body: layout.prefix,
          signal: AbortSignal.any([h.signal, AbortSignal.timeout(60000)]),
        });
      } catch {
        h.signal.throwIfAborted();
        if (attempt === 1) continue;
        throw new ProviderError('PROVIDER_CONNECTION', true);
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        if ([400, 413, 422, 501].includes(res.status)) return null;
        if (attempt === 1 && [401, 403, 503].includes(res.status)) continue;
        throw new ProviderError(
          `PROVIDER_HTTP_${res.status}`,
          res.status === 408 || res.status === 429 || res.status >= 500,
        );
      }
      let bodyJson: unknown;
      try {
        bodyJson = JSON.parse(await res.text());
      } catch {
        return null;
      }
      const parsed = patchSchema.safeParse(bodyJson);
      if (!parsed.success) return null;
      const patch = parsed.data;
      const header = Buffer.from(patch.patched_prefix_b64, 'base64');
      const ghost = Buffer.from(patch.ghost_sample_hex, 'hex');
      if (
        patch.client_prefix_size !== layout.prefix.length ||
        header.length !== patch.patched_prefix_size ||
        patch.ghost_offset !== header.length + layout.payloadSize ||
        patch.final_size !== patch.ghost_offset + ghost.length
      )
        return null;

      timings.instant_patch_ms = Date.now() - patchStartedAt;
      h.onTimings?.(timings);
      await h.progress({ stage: 'receiving' });

      const stream = Readable.toWeb(
        Readable.from(
          (async function* () {
            yield header;
            const payloadStream = createReadStream(source.path, {
              start: layout.payloadStart,
              highWaterMark: 1024 * 1024,
            });
            try {
              for await (const chunk of payloadStream) {
                h.signal.throwIfAborted();
                yield chunk as Buffer;
              }
            } finally {
              payloadStream.destroy();
            }
            if (ghost.length) yield ghost;
          })(),
        ),
      ) as ReadableStream<Uint8Array>;
      return new Response(stream, {
        status: 200,
        headers: {
          'content-type': 'video/mp4',
          'content-length': String(patch.final_size),
        },
      });
    }
    return null;
  }
  async standard(source: Source, h: Hooks, method: 'orion' | 'luna' = 'orion') {
    const timings: ProviderTimings = {};
    try {
      const initStartedAt = Date.now();
      const session = await this.init(
        source.filename,
        source.size,
        Math.ceil(source.size / this.chunkBytes),
        h,
        method,
      );
      timings.ps_init_ms = Date.now() - initStartedAt;
      const uploadStartedAt = Date.now();
      await this.chunks(
        source,
        this.ps,
        () => '/api/upload/chunk',
        (i) => ({ ...session, chunk_index: String(i) }),
        this.chunkBytes,
        0,
        h,
      );
      timings.ps_upload_ms = Date.now() - uploadStartedAt;
      const completeStartedAt = Date.now();
      const response = await this.complete(session, h);
      timings.ps_complete_wait_ms = Date.now() - completeStartedAt;
      return response;
    } finally {
      h.onTimings?.(timings);
    }
  }
  private async probeEncoderLoad(
    origin: string,
    signal: AbortSignal,
  ): Promise<number | undefined> {
    try {
      const res = await this.fetcher(new URL('/loadz', origin), {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
      });
      if (!res.ok) {
        await res.body?.cancel();
        return undefined;
      }
      const text = await res.text();
      if (text.length > 4096) return undefined;
      const parsed = loadSchema.safeParse(JSON.parse(text));
      return parsed.success ? parsed.data.load : undefined;
    } catch {
      return undefined;
    }
  }
  private async rankEncoders(signal: AbortSignal): Promise<string[]> {
    if (this.encoders.length <= 1) return [...this.encoders];
    const measured = await Promise.all(
      this.encoders.map(async (origin, index) => ({
        origin,
        index,
        load: await this.probeEncoderLoad(origin, signal),
      })),
    );
    measured.sort((a, b) => {
      const aLoad = a.load ?? Number.POSITIVE_INFINITY;
      const bLoad = b.load ?? Number.POSITIVE_INFINITY;
      if (aLoad !== bLoad) return aLoad - bLoad;
      return a.index - b.index;
    });
    return measured.map((entry) => entry.origin);
  }
  async encoded(source: Source, h: Hooks, method: 'orion' | 'luna' = 'orion') {
    if (source.size > ENCODER_MAX_BYTES)
      throw new AppError(
        'ENCODER_LIMIT',
        'Encoder input must be at most 1500 MB.',
      );
    const timings: ProviderTimings = {};
    try {
      await h.progress({ stage: 'connecting' });
      const encoderInitStartedAt = Date.now();
      const candidates = await this.rankEncoders(h.signal);
      const makeSchema = z.object({
        jobid: z.string().min(1),
        jobtoken: z.string().min(1),
      });
      let encoderOrigin = candidates[0];
      let job: z.infer<typeof makeSchema> | undefined;
      let lastMakeError: unknown;
      const attemptedOrigins = new Set<string>();
      for (let i = 0; i < candidates.length; i++) {
        const candidate = candidates[i];
        const hasMoreCandidates = i < candidates.length - 1;
        const requestedServer = encoderServerParam(candidate);
        try {
          const token = this.parseResponse(
            z.object({ token: z.string().min(1), encoder_server: z.string() }),
            await this.json(
              this.passport,
              '/passport/api/thirdparty/genenc',
              {
                key: this.config.key,
                ...(requestedServer ? { encoderserver: requestedServer } : {}),
              },
              { method: 'GET' },
              h,
            ),
          );
          let mintedOrigin: string;
          try {
            mintedOrigin = approvedBase(token.encoder_server, 'encoder');
          } catch {
            throw new ProviderError('ENCODER_ORIGIN');
          }
          if (attemptedOrigins.has(mintedOrigin)) continue;
          attemptedOrigins.add(mintedOrigin);
          job = this.parseResponse(
            makeSchema,
            await this.json(
              mintedOrigin,
              '/api/make',
              { token: token.token },
              { method: 'POST' },
              h,
            ),
          );
          encoderOrigin = mintedOrigin;
          break;
        } catch (e) {
          h.signal.throwIfAborted();
          lastMakeError = e;
          const alternateFallback =
            hasMoreCandidates &&
            Boolean(requestedServer) &&
            e instanceof ProviderError &&
            (e.code === 'PROVIDER_HTTP_400' ||
              e.code === 'PROVIDER_HTTP_401' ||
              e.code === 'PROVIDER_HTTP_403' ||
              e.code === 'PROVIDER_HTTP_404');
          if (
            !hasMoreCandidates ||
            !(e instanceof ProviderError) ||
            (!e.retryable && !alternateFallback)
          )
            throw e;
        }
      }
      if (!job) throw lastMakeError ?? new ProviderError('PROVIDER_CONNECTION');
      timings.encoder_server = encoderOrigin;
      timings.encoder_init_ms = Date.now() - encoderInitStartedAt;
      h.onEncoderSelected?.(encoderOrigin);
      await h.progress({ stage: 'connecting', provider_job_id: job.jobid });
      const encoderUploadStartedAt = Date.now();
      await this.chunks(
        source,
        encoderOrigin,
        (i) => `/api/upload/${i}`,
        () => job,
        5 * 1024 * 1024,
        1,
        h,
        Math.max(this.concurrency, 4),
      );
      const finish = this.parseResponse(
        z.object({ sse: z.string() }),
        await this.json(
          encoderOrigin,
          '/api/upload/finish',
          job,
          { method: 'POST' },
          h,
        ),
      );
      timings.encoder_upload_ms = Date.now() - encoderUploadStartedAt;
      const progressUrl = new URL(finish.sse, encoderOrigin);
      if (
        progressUrl.origin !== encoderOrigin ||
        progressUrl.username ||
        progressUrl.password ||
        progressUrl.search ||
        progressUrl.hash ||
        !progressUrl.pathname.startsWith('/api/progress/') ||
        progressUrl.pathname !==
          `/api/progress/${encodeURIComponent(job.jobid)}`
      )
        throw new ProviderError('ENCODER_PROGRESS_URL');
      const encoderRenderStartedAt = Date.now();
      let encId: string | undefined;
      for (let attempt = 0; attempt < 4 && !encId; attempt++) {
        if (attempt)
          await delay(this.retryBase * 2 ** attempt, undefined, {
            signal: h.signal,
          });
        try {
          const response = await this.request(
            encoderOrigin,
            progressUrl.pathname,
            {},
            { method: 'GET' },
            h.signal,
            20 * 60 * 1000,
          );
          if (!response.body) throw new ProviderError('ENCODER_STREAM');
          for await (const event of sseEvents(response.body)) {
            if (event.event === 'failed')
              throw new ProviderError('ENCODER_FAILED');
            if (event.event === 'done') {
              encId = encoderOutputId(
                event.output_url_base64 || '',
                encoderOrigin,
              );
              break;
            }
            if (
              ['queued', 'setting_up_env', 'rendering', 'processing'].includes(
                event.event,
              )
            )
              await h.progress({
                stage: 'encoding',
                encoder_event: event.event,
                ...(event.event === 'rendering' &&
                typeof event.percent === 'number' &&
                Number.isFinite(event.percent)
                  ? {
                      encoder_percent: Math.max(
                        0,
                        Math.min(100, event.percent),
                      ),
                    }
                  : {}),
              });
          }
        } catch (e) {
          h.signal.throwIfAborted();
          if (e instanceof ProviderError && !e.retryable) throw e;
        }
      }
      if (!encId) throw new ProviderError('ENCODER_PROGRESS_LOST');
      timings.encoder_render_ms = Date.now() - encoderRenderStartedAt;
      const psInitStartedAt = Date.now();
      const session = await this.init(`${encId}.mp4`, 1, 1, h, method);
      timings.ps_init_ms = Date.now() - psInitStartedAt;
      const psCompleteStartedAt = Date.now();
      const response = await this.complete(
        session,
        h,
        encId,
        encoderServerParam(encoderOrigin),
      );
      timings.ps_complete_wait_ms = Date.now() - psCompleteStartedAt;
      return response;
    } finally {
      h.onTimings?.(timings);
    }
  }
}
