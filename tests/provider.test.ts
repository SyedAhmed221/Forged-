import { describe, it, expect, vi } from 'vitest';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createWriteStream } from 'node:fs';
import {
  TikQuick,
  parseOTU,
  approvedBase,
  extractFaststartPrefix,
} from '../services/worker/src/providers/tikquick';
import { byteRanges, recoveryDecision } from '../packages/shared/src';
describe('standard upload-to-download contract', () => {
  it('uploads exact raw chunks with bounded concurrency and streams the binary result', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'forged-test-'));
    const source = Buffer.from('0123456789a');
    await writeFile(join(dir, 'in.mp4'), source);
    const chunks = new Map<number, Buffer>();
    let active = 0,
      max = 0,
      complete = 0;
    const failures = new Set<number>();
    const fake = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
      const u = new URL(String(input));
      if (u.pathname.endsWith('genotu'))
        return Response.json({
          token: 'secret',
          user_id: 'user',
          expires_at: '2099-01-01 00:00:00',
        });
      if (u.pathname.endsWith('/init')) {
        expect(JSON.parse(String(init?.body))).toEqual({
          filename: 'in.mp4',
          total_size: 11,
          total_chunks: 3,
        });
        return Response.json({ job_id: 'job', job_otu: 'otu' });
      }
      if (u.pathname.endsWith('/chunk')) {
        const index = Number(u.searchParams.get('chunk_index'));
        active++;
        max = Math.max(max, active);
        await new Promise((r) => setTimeout(r, 5));
        active--;
        if (index === 1 && !failures.has(index)) {
          failures.add(index);
          return new Response('', { status: 503 });
        }
        chunks.set(index, Buffer.from(init?.body as Uint8Array));
        return new Response('ok');
      }
      expect(init?.method).toBe('POST');
      complete++;
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new Uint8Array([0, 0, 0, 24]));
            c.enqueue(new TextEncoder().encode('ftypisom'));
            c.close();
          },
        }),
        { headers: { 'content-type': 'video/mp4' } },
      );
    }) as typeof fetch;
    try {
      const events: unknown[] = [];
      let begun = false;
      const res = await new TikQuick({
        key: 'test',
        fetch: fake,
        chunkBytes: 4,
        retryBaseMs: 1,
      }).standard(
        { path: join(dir, 'in.mp4'), filename: 'in.mp4', size: 11 },
        {
          signal: new AbortController().signal,
          progress: async (p) => {
            events.push(p);
          },
          beforeComplete: async () => {
            begun = true;
          },
        },
      );
      await pipeline(
        Readable.fromWeb(
          res.body! as import('node:stream/web').ReadableStream<Uint8Array>,
        ),
        createWriteStream(join(dir, 'download.mp4')),
      );
      expect(
        Buffer.concat([chunks.get(0)!, chunks.get(1)!, chunks.get(2)!]),
      ).toEqual(source);
      expect(max).toBe(2);
      expect(complete).toBe(1);
      expect(begun).toBe(true);
      expect(events).toContainEqual({
        stage: 'sending',
        uploaded_bytes: 11,
        total_bytes: 11,
      });
      expect((await readFile(join(dir, 'download.mp4'))).toString()).toContain(
        'ftypisom',
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it('rejects expired/malformed tokens and unapproved hosts', () => {
    expect(() =>
      parseOTU({ token: 'x', user_id: 'u', expires_at: '2000-01-01 00:00:00' }),
    ).toThrow();
    expect(() => parseOTU({ token: 'x' })).toThrow();
    expect(() =>
      approvedBase('https://ps.tikquick.online.evil.test', 'ps'),
    ).toThrow();
    expect(() =>
      approvedBase('https://ps.tikquick.online@evil.test', 'ps'),
    ).toThrow();
  });
  it('calculates partial ranges and distinct index bases', () => {
    expect(byteRanges(11, 4)).toEqual([
      { index: 0, start: 0, end: 4 },
      { index: 1, start: 4, end: 8 },
      { index: 2, start: 8, end: 11 },
    ]);
    expect(byteRanges(11, 4, 1).map((r) => r.index)).toEqual([1, 2, 3]);
  });
  it('restarts pre-completion crashes but fences ambiguous completions', () => {
    expect(recoveryDecision(false, 1)).toBe('restart');
    expect(recoveryDecision(true, 1)).toBe('ambiguous');
    expect(recoveryDecision(false, 3)).toBe('failed');
  });
});

function mp4Box(type: string, payload: Buffer): Buffer {
  const buf = Buffer.alloc(8 + payload.length);
  buf.writeUInt32BE(buf.length, 0);
  buf.write(type, 4, 4, 'ascii');
  payload.copy(buf, 8);
  return buf;
}

describe('worker faststart prefix extraction and instantPatch', () => {
  it('extracts prefix from valid faststart MP4 and rejects fragmented or trailing-moov files', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'forged-faststart-'));
    try {
      const ftyp = mp4Box('ftyp', Buffer.from('isom\x00\x00\x02\x00isom'));
      const mvhd = mp4Box('mvhd', Buffer.alloc(16));
      const moov = mp4Box('moov', mvhd);
      const free = mp4Box('free', Buffer.alloc(0));
      const payload = Buffer.from('VIDEO_PAYLOAD_BYTES');
      const mdat = mp4Box('mdat', payload);

      const faststartBuf = Buffer.concat([ftyp, moov, free, mdat]);
      const faststartPath = join(dir, 'faststart.mp4');
      await writeFile(faststartPath, faststartBuf);
      const extracted = await extractFaststartPrefix(
        faststartPath,
        faststartBuf.length,
      );
      expect(extracted).toBeDefined();
      expect(extracted?.payloadStart).toBe(
        ftyp.length + moov.length + free.length + 8,
      );
      expect(extracted?.payloadSize).toBe(payload.length);
      expect(extracted?.prefix.length).toBe(extracted?.payloadStart);

      // Fragmented MP4 (Topaz Video AI style: moov with mvex + moof/mdat)
      const mvex = mp4Box('mvex', Buffer.alloc(8));
      const fragMoov = mp4Box('moov', Buffer.concat([mvhd, mvex]));
      const moof = mp4Box('moof', Buffer.alloc(12));
      const fragBuf = Buffer.concat([ftyp, fragMoov, moof, mdat]);
      const fragPath = join(dir, 'frag.mp4');
      await writeFile(fragPath, fragBuf);
      expect(
        await extractFaststartPrefix(fragPath, fragBuf.length),
      ).toBeUndefined();

      // Trailing moov (mdat before moov)
      const trailingBuf = Buffer.concat([ftyp, mdat, moov]);
      const trailingPath = join(dir, 'trailing.mp4');
      await writeFile(trailingPath, trailingBuf);
      expect(
        await extractFaststartPrefix(trailingPath, trailingBuf.length),
      ).toBeUndefined();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('patches faststart MP4 via /api/v2/patch and streams assembled output', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'forged-instant-'));
    try {
      const ftyp = mp4Box('ftyp', Buffer.from('isom\x00\x00\x02\x00isom'));
      const moov = mp4Box('moov', mp4Box('mvhd', Buffer.alloc(16)));
      const payload = Buffer.from('RAW_MEDIA_STREAM_DATA_1234567890');
      const mdat = mp4Box('mdat', payload);
      const fileBuf = Buffer.concat([ftyp, moov, mdat]);
      const filePath = join(dir, 'in.mp4');
      await writeFile(filePath, fileBuf);

      const prefixLen = ftyp.length + moov.length + 8;
      const patchedHeader = Buffer.concat([
        ftyp,
        mp4Box('moov', mp4Box('mvhd', Buffer.alloc(20))),
        Buffer.alloc(8),
      ]);
      const ghost = Buffer.from('0000000400000000', 'hex');
      const ghostOffset = patchedHeader.length + payload.length;
      const finalSize = ghostOffset + ghost.length;

      let patchCalls = 0;
      const fake = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
        const u = new URL(String(input));
        if (u.pathname.endsWith('genotu'))
          return Response.json({
            token: 'a'.repeat(64),
            user_id: 'u1',
            expires_at: '2099-01-01 00:00:00',
          });
        if (u.pathname === '/api/v2/patch') {
          patchCalls++;
          expect(u.searchParams.get('selectmethod')).toBe('orion');
          expect(
            (init?.headers as Record<string, string>)['X-Original-File-Size'],
          ).toBe(String(fileBuf.length));
          // Retry once on transient 503 with fresh OTU token
          if (patchCalls === 1) return new Response('busy', { status: 503 });
          return Response.json({
            patched_prefix_b64: patchedHeader.toString('base64'),
            patched_prefix_size: patchedHeader.length,
            client_prefix_size: prefixLen,
            ghost_sample_hex: ghost.toString('hex'),
            ghost_offset: ghostOffset,
            final_size: finalSize,
          });
        }
        throw new Error(`Unexpected URL: ${u}`);
      }) as typeof fetch;

      const res = await new TikQuick({ key: 'test', fetch: fake }).instantPatch(
        { path: filePath, filename: 'in.mp4', size: fileBuf.length },
        {
          signal: new AbortController().signal,
          progress: async () => {},
          beforeComplete: async () => {},
        },
        'orion',
      );
      expect(res).not.toBeNull();
      const assembled = Buffer.from(await res!.arrayBuffer());
      expect(assembled).toEqual(Buffer.concat([patchedHeader, payload, ghost]));
      expect(patchCalls).toBe(2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('returns null on 422 so caller falls back cleanly to chunked upload', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'forged-instant-fb-'));
    try {
      const ftyp = mp4Box('ftyp', Buffer.from('isom\x00\x00\x02\x00isom'));
      const moov = mp4Box('moov', mp4Box('mvhd', Buffer.alloc(16)));
      const mdat = mp4Box('mdat', Buffer.from('PAYLOAD'));
      const fileBuf = Buffer.concat([ftyp, moov, mdat]);
      const filePath = join(dir, 'in.mp4');
      await writeFile(filePath, fileBuf);

      const fake = vi.fn(async (input: URL | RequestInfo) => {
        const u = new URL(String(input));
        if (u.pathname.endsWith('genotu'))
          return Response.json({
            token: 'b'.repeat(64),
            user_id: 'u1',
            expires_at: '2099-01-01 00:00:00',
          });
        return new Response('unsupported', { status: 422 });
      }) as typeof fetch;

      const res = await new TikQuick({ key: 'test', fetch: fake }).instantPatch(
        { path: filePath, filename: 'in.mp4', size: fileBuf.length },
        {
          signal: new AbortController().signal,
          progress: async () => {},
          beforeComplete: async () => {},
        },
      );
      expect(res).toBeNull();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('preserves primary ProviderError instead of AbortError during parallel chunk failure', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'forged-chunk-err-'));
    try {
      const fileBuf = Buffer.alloc(12);
      const filePath = join(dir, 'in.mp4');
      await writeFile(filePath, fileBuf);

      const fake = vi.fn(async (input: URL | RequestInfo, init?: RequestInit) => {
        const u = new URL(String(input));
        if (u.pathname.endsWith('genotu'))
          return Response.json({
            token: 'c'.repeat(64),
            user_id: 'u1',
            expires_at: '2099-01-01 00:00:00',
          });
        if (u.pathname.endsWith('/init'))
          return Response.json({ job_id: 'j1', job_otu: 'o1' });
        if (u.pathname.endsWith('/chunk')) {
          const idx = Number(u.searchParams.get('chunk_index'));
          if (idx === 0) {
            // Wait until aborted by lane 1's 404
            await new Promise((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () =>
                reject(new DOMException('Aborted', 'AbortError')),
              );
            });
          }
          return new Response('not found', { status: 404 });
        }
        return new Response('ok');
      }) as typeof fetch;

      await expect(
        new TikQuick({
          key: 'test',
          fetch: fake,
          chunkBytes: 4,
          concurrency: 2,
          retryBaseMs: 1,
        }).standard(
          { path: filePath, filename: 'in.mp4', size: 12 },
          {
            signal: new AbortController().signal,
            progress: async () => {},
            beforeComplete: async () => {},
          },
        ),
      ).rejects.toMatchObject({ code: 'PROVIDER_HTTP_404' });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
