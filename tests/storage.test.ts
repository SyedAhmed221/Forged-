import { it, expect, vi, beforeEach } from 'vitest';
import { Readable } from 'node:stream';
import { mkdtemp, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const state = vi.hoisted(() => ({
  bytes: Buffer.alloc(0),
  etag: '"test-etag"',
  ranges: [] as Array<{ range?: string; ifMatch?: string }>,
  failRangeOnce: false,
  abort: vi.fn(),
  deleted: false,
}));
vi.mock('@aws-sdk/client-s3', () => {
  class Command {
    constructor(public input: Record<string, unknown>) {}
  }
  class HeadObjectCommand extends Command {}
  class DeleteObjectCommand extends Command {}
  class GetObjectCommand extends Command {}
  return {
    HeadObjectCommand,
    DeleteObjectCommand,
    PutObjectCommand: Command,
    CopyObjectCommand: Command,
    GetObjectCommand,
    S3Client: class {
      async send(c: Command) {
        if (c instanceof DeleteObjectCommand) {
          state.deleted = true;
          return {};
        }
        if (c instanceof GetObjectCommand) {
          const range = c.input.Range as string | undefined;
          const ifMatch = c.input.IfMatch as string | undefined;
          state.ranges.push({ range, ifMatch });
          if (state.failRangeOnce) {
            state.failRangeOnce = false;
            return { Body: Readable.from([Buffer.from('short')]) };
          }
          if (range) {
            const match = /^bytes=(\d+)-(\d+)$/.exec(range);
            if (!match) throw new Error(`Bad range: ${range}`);
            const slice = state.bytes.subarray(
              Number(match[1]),
              Number(match[2]) + 1,
            );
            // Split each range into multiple chunks to exercise write buffering.
            const mid = Math.floor(slice.length / 2);
            return {
              Body: Readable.from([
                slice.subarray(0, mid),
                slice.subarray(mid),
              ]),
            };
          }
          return { Body: Readable.from([state.bytes]) };
        }
        return { ContentLength: state.bytes.length, ETag: state.etag };
      }
    },
  };
});
vi.mock('@aws-sdk/lib-storage', () => ({
  Upload: class {
    body: Readable;
    constructor(options: { params: { Body: Readable } }) {
      this.body = options.params.Body;
    }
    async done() {
      const parts: Buffer[] = [];
      for await (const chunk of this.body) parts.push(Buffer.from(chunk));
      state.bytes = Buffer.concat(parts);
    }
    async abort() {
      state.abort();
    }
  },
}));
import { storeOutput, toFile } from '../packages/shared/src/storage';
beforeEach(() => {
  state.bytes = Buffer.alloc(0);
  state.etag = '"test-etag"';
  state.ranges = [];
  state.failRangeOnce = false;
  state.deleted = false;
  state.abort.mockClear();
  process.env.R2_BUCKET_NAME = 'test-bucket';
});
it('streams multiple binary frames to storage and checks the resulting object size', async () => {
  const parts = [
    Buffer.from([0, 0, 0, 24]),
    Buffer.from('ftypisom'),
    Buffer.alloc(8192, 7),
  ];
  const response = new Response(
    new ReadableStream({
      start(c) {
        parts.forEach((p) => c.enqueue(p));
        c.close();
      },
    }),
  );
  const progress = vi.fn(async () => {});
  expect(
    await storeOutput(
      response,
      'output/test',
      new AbortController().signal,
      progress,
    ),
  ).toBe(8204);
  expect(state.bytes).toEqual(Buffer.concat(parts));
  expect(progress).toHaveBeenLastCalledWith(8204);
});
it('aborts multipart storage and deletes incomplete output after a broken response', async () => {
  const response = new Response(
    new ReadableStream({
      start(c) {
        c.enqueue(Buffer.from('partial'));
        c.error(new Error('disconnected'));
      },
    }),
  );
  await expect(
    storeOutput(
      response,
      'output/test',
      new AbortController().signal,
      async () => {},
    ),
  ).rejects.toThrow();
  expect(state.abort).toHaveBeenCalled();
  expect(state.deleted).toBe(true);
});
it('rejects zero-length output even with a successful HTTP response', async () => {
  await expect(
    storeOutput(
      new Response(''),
      'empty',
      new AbortController().signal,
      async () => {},
    ),
  ).rejects.toThrow();
  expect(state.deleted).toBe(true);
});

it('downloads large objects with parallel ranged requests and exact byte fidelity', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forged-storage-range-'));
  const target = join(dir, 'source.mp4');
  const payload = Buffer.alloc(10000);
  for (let i = 0; i < payload.length; i++) payload[i] = (i * 31) & 0xff;
  state.bytes = payload;
  try {
    await toFile('source/test', target, new AbortController().signal, 2048);
    expect(await readFile(target)).toEqual(payload);
    expect(state.ranges).toHaveLength(5);
    expect(state.ranges.every((r) => r.ifMatch === '"test-etag"')).toBe(true);
    expect(state.ranges.map((r) => r.range).sort()).toEqual([
      'bytes=0-2047',
      'bytes=2048-4095',
      'bytes=4096-6143',
      'bytes=6144-8191',
      'bytes=8192-9999',
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('removes partial local file if a ranged download returns truncated bytes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forged-storage-trunc-'));
  const target = join(dir, 'source.mp4');
  state.bytes = Buffer.alloc(5000, 3);
  state.failRangeOnce = true;
  try {
    await expect(
      toFile('source/test', target, new AbortController().signal, 2048),
    ).rejects.toThrow();
    await expect(access(target)).rejects.toThrow();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
