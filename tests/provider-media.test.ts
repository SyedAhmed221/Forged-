import { afterAll, beforeAll, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { inspectMedia } from '../services/worker/src/media';
import {
  inspectProviderMedia,
  paddingSuffix,
  extradataPatchSuffix,
  decodedFrameCount,
} from '../services/worker/src/provider-media';

const exec = promisify(execFile);

it('counts selected frames once for grouped and ordinary media', () => {
  expect(
    decodedFrameCount({
      stream_groups: [{ streams: [{ nb_read_frames: '1264' }] }],
      streams: [{ nb_read_frames: '1264' }],
    }),
  ).toBe(1264);
  expect(decodedFrameCount({ streams: [{ nb_read_frames: '192' }] })).toBe(192);
  for (const streams of [
    [],
    [{ nb_read_frames: 'N/A' }],
    [{ nb_read_frames: 0 }],
    [{ nb_read_frames: 2 }, { nb_read_frames: 2 }],
  ])
    expect(() => decodedFrameCount({ streams })).toThrow();
});

it('recognizes only a trailing repeated eight-byte sample reference', () => {
  expect(
    paddingSuffix('size=200|pos=100\nsize=8|pos=300\nsize=8|pos=300'),
  ).toEqual({ real: 1, count: 2, position: 300 });
  for (const table of [
    '',
    'size=8|pos=300',
    'size=200|pos=100',
    'size=200|pos=100\nsize=8|pos=300\nsize=8|pos=308',
    'size=200|pos=100\nsize=8|pos=300\nsize=200|pos=400',
    'size=200|pos=100\nsize=8|pos=N/A',
  ])
    expect(paddingSuffix(table)).toBeUndefined();
});

it('recognizes only a tiny trailing New Extradata patch suffix (TikQuick v27)', () => {
  // Exact pattern from TikQuick v27 output on Nex 3 Finished.mp4
  expect(
    extradataPatchSuffix(
      'size=647|pos=384653583\nsize=74|pos=384654879\nsize=92|pos=384654953|side_data_type=New Extradata\n\nsize=47|pos=384655045\n',
    ),
  ).toEqual({ real: 2, count: 2 });

  // Standalone side_data_type line variant
  expect(
    extradataPatchSuffix(
      'size=2000|pos=100\nsize=92|pos=2100\nsize=47|pos=2192\n',
    ),
  ).toBeUndefined();
  expect(
    extradataPatchSuffix(
      'size=2000|pos=100\nsize=92|pos=2100\nside_data_type=New Extradata\nsize=47|pos=2192\n',
    ),
  ).toEqual({ real: 1, count: 2 });

  expect(
    extradataPatchSuffix(
      'size=2000|pos=100|flags=K__\nsize=500|pos=2100|flags=___\nsize=92|pos=2600|flags=___\nside_data_type=New Extradata\nsize=47|pos=2692|flags=___\n',
    ),
  ).toEqual({ real: 2, count: 2, keyFrames: 1 });

  // Must fail closed on mid-stream New Extradata, oversized trailing packets, or no real frames
  for (const table of [
    '',
    'size=92|pos=100|side_data_type=New Extradata',
    'size=2000|pos=100\nsize=92|pos=2100|side_data_type=New Extradata\nsize=5000|pos=2192',
    'size=2000|pos=100\nsize=92|pos=2100|side_data_type=New Extradata\n' +
      Array.from({ length: 17 }, (_, i) => `size=47|pos=${2200 + i * 47}`).join(
        '\n',
      ),
  ])
    expect(extradataPatchSuffix(table)).toBeUndefined();
});

// Enable real decoder regression checks with the worker's configured tools.
const mediaTest = it.skipIf(
  !process.env.FFMPEG_PATH || !process.env.FFPROBE_PATH,
);
let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forged-media-test-'));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

mediaTest(
  'validates real content while preserving the provider artifact byte for byte',
  async () => {
    const bytes = await readFile('tests/fixtures/tikquick-v23.mp4');
    const path = join(dir, 'patched.mp4');
    await writeFile(path, bytes);
    await expect(
      inspectMedia(path, AbortSignal.timeout(60000), true),
    ).rejects.toMatchObject({ code: 'INVALID_MEDIA' });
    await expect(
      inspectProviderMedia(path, AbortSignal.timeout(60000)),
    ).resolves.toMatchObject({
      validation: 'tikquick_content',
      padding_samples: 57,
    });
    expect(await readFile(path)).toEqual(bytes);
    await expect(access(`${path}.validation.mp4`)).rejects.toThrow();
  },
);

mediaTest(
  'rejects unexpected padding bytes and corrupt real frames',
  async () => {
    const original = await readFile('tests/fixtures/tikquick-v23.mp4');
    const badPadding = Buffer.from(original);
    badPadding[badPadding.length - 1] = 1;
    const badFrames = Buffer.from(original);
    const start = badFrames.indexOf(Buffer.from('mdat')) + 4;
    expect(start).toBeGreaterThan(4);
    badFrames.fill(0, start, start + 300);
    for (const [name, bytes] of [
      ['padding', badPadding],
      ['frames', badFrames],
    ] as const) {
      const path = join(dir, `${name}.mp4`);
      await writeFile(path, bytes);
      await expect(
        inspectProviderMedia(path, AbortSignal.timeout(60000)),
      ).rejects.toThrow();
    }
  },
);

mediaTest(
  'fast verification passes clean >2s multi-GOP video and rejects mid-stream P-frame, keyframe, and tail corruption',
  async () => {
    const cleanPath = join(dir, 'clean-3s.mp4');
    await exec(process.env.FFMPEG_PATH!, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x180:rate=60:duration=3',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=3',
      '-c:v',
      'libx264',
      '-g',
      '60',
      '-keyint_min',
      '60',
      '-sc_threshold',
      '0',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      cleanPath,
    ]);

    const cleanBytes = await readFile(cleanPath);
    await expect(
      inspectProviderMedia(cleanPath, AbortSignal.timeout(60000)),
    ).resolves.toMatchObject({
      duration: expect.any(Number),
    });
    expect(await readFile(cleanPath)).toEqual(cleanBytes);

    // Inspect packet byte offsets to corrupt specific frames: a keyframe,
    // a mid-stream non-keyframe (P-frame), and a frame near EOF.
    const { stdout: pktTable } = await exec(process.env.FFPROBE_PATH!, [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_packets',
      '-show_entries',
      'packet=size,pos,flags',
      '-of',
      'compact=p=0',
      cleanPath,
    ]);
    const packets = pktTable
      .trim()
      .split(/\r?\n/)
      .map((line) => {
        const f = Object.fromEntries(line.split('|').map((v) => v.split('=')));
        return { size: Number(f.size), pos: Number(f.pos), flags: f.flags };
      });
    const secondKey = packets.find((p, idx) => idx > 0 && p.flags?.startsWith('K'));
    const midNonKey = packets.find(
      (p, idx) => idx > 30 && idx < 90 && !p.flags?.startsWith('K') && p.size > 64,
    );
    const tailNonKey = packets
      .slice(-10)
      .find((p) => !p.flags?.startsWith('K') && p.size > 32);
    expect(secondKey).toBeDefined();
    expect(midNonKey).toBeDefined();
    expect(tailNonKey).toBeDefined();

    for (const [label, target] of [
      ['bad-keyframe', secondKey!],
      ['bad-mid-pframe', midNonKey!],
      ['bad-tail-frame', tailNonKey!],
    ] as const) {
      const corrupted = Buffer.from(cleanBytes);
      corrupted.fill(0xff, target.pos, target.pos + Math.min(target.size, 64));
      const badPath = join(dir, `${label}.mp4`);
      await writeFile(badPath, corrupted);
      await expect(
        inspectProviderMedia(badPath, AbortSignal.timeout(60000)),
      ).rejects.toMatchObject({ code: 'INVALID_MEDIA' });
    }
  },
);
