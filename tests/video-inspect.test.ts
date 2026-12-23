import { describe, expect, it } from 'vitest';
import {
  describeAspectRatio,
  evaluateCompressionRisk,
  formatAudioCodec,
  formatBitrateMbps,
  formatBytes,
  formatDuration,
  formatFps,
  formatVideoCodec,
  inspectVideoBlob,
  type VideoSpecs,
} from '../apps/web/lib/video-inspect';

function atom(type: string, ...contents: Buffer[]): Buffer {
  const size = 8 + contents.reduce((sum, part) => sum + part.length, 0);
  const header = Buffer.alloc(8);
  header.writeUInt32BE(size, 0);
  header.write(type, 4, 'ascii');
  return Buffer.concat([header, ...contents]);
}

function atom64(type: string, ...contents: Buffer[]): Buffer {
  const size = 16 + contents.reduce((sum, part) => sum + part.length, 0);
  const header = Buffer.alloc(16);
  header.writeUInt32BE(1, 0);
  header.write(type, 4, 'ascii');
  header.writeBigUInt64BE(BigInt(size), 8);
  return Buffer.concat([header, ...contents]);
}

function atomOpenEnded(type: string, ...contents: Buffer[]): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(0, 0);
  header.write(type, 4, 'ascii');
  return Buffer.concat([header, ...contents]);
}

function uints(...values: number[]): Buffer {
  const data = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => data.writeUInt32BE(value >>> 0, index * 4));
  return data;
}

function buildTkhd({
  width,
  height,
  rotation = 0,
}: {
  width: number;
  height: number;
  rotation?: 0 | 90 | 180 | 270;
}): Buffer {
  const body = Buffer.alloc(84);
  const matrixOffset = 40;
  // Standard 3x3 fixed-point matrix [a, b, u, c, d, v, tx, ty, w]
  let a = 1;
  let b = 0;
  let c = 0;
  let d = 1;
  if (rotation === 90) {
    a = 0;
    b = 1;
    c = -1;
    d = 0;
  } else if (rotation === 180) {
    a = -1;
    b = 0;
    c = 0;
    d = -1;
  } else if (rotation === 270) {
    a = 0;
    b = -1;
    c = 1;
    d = 0;
  }
  body.writeInt32BE(a * 65536, matrixOffset);
  body.writeInt32BE(b * 65536, matrixOffset + 4);
  body.writeInt32BE(c * 65536, matrixOffset + 12);
  body.writeInt32BE(d * 65536, matrixOffset + 16);
  body.writeInt32BE(1 << 30, matrixOffset + 32); // w = 1.0 in 2.30 fixed point
  body.writeUInt32BE(width << 16, 76);
  body.writeUInt32BE(height << 16, 80);
  return atom('tkhd', body);
}

function buildVideoSampleEntry(
  codec: string,
  width: number,
  height: number,
): Buffer {
  const entry = Buffer.alloc(78);
  entry.writeUInt16BE(width, 24);
  entry.writeUInt16BE(height, 26);
  return atom(codec, entry);
}

function buildAudioSampleEntry({
  codec = 'mp4a',
  channels = 2,
  sampleRate = 48000,
  qtVersion = 0,
}: {
  codec?: string;
  channels?: number;
  sampleRate?: number;
  qtVersion?: 0 | 2;
} = {}): Buffer {
  if (qtVersion === 2) {
    const entry = Buffer.alloc(52);
    entry.writeUInt16BE(2, 8);
    entry.writeDoubleBE(sampleRate, 32);
    entry.writeUInt32BE(channels, 40);
    return atom(codec, entry);
  }
  const entry = Buffer.alloc(28);
  entry.writeUInt16BE(channels, 16);
  entry.writeUInt32BE((sampleRate << 16) >>> 0, 24);
  return atom(codec, entry);
}

function buildStts(entries: Array<[number, number]>): Buffer {
  const values: number[] = [0, entries.length];
  for (const [count, delta] of entries) {
    values.push(count, delta);
  }
  return atom('stts', uints(...values));
}

function buildStsz(sampleSize: number, sampleCount: number): Buffer {
  return atom('stsz', uints(0, sampleSize, sampleCount));
}

function buildMdhdV1(timescale: number, duration: number): Buffer {
  const body = Buffer.alloc(32);
  body.writeUInt8(1, 0);
  body.writeUInt32BE(timescale, 20);
  body.writeBigUInt64BE(BigInt(duration), 24);
  return atom('mdhd', body);
}

interface SyntheticVideoOptions {
  brand?: string;
  width?: number;
  height?: number;
  rotation?: 0 | 90 | 180 | 270;
  codec?: string;
  timescale?: number;
  sttsEntries?: Array<[number, number]>;
  videoSampleSizeBytes?: number;
  audio?: {
    codec?: string;
    channels?: number;
    sampleRate?: number;
    qtVersion?: 0 | 2;
  } | null;
  trailingMoov?: boolean;
  mdatBytes?: number;
  mdatMode?: 'standard' | 'wide64' | 'open-ended';
  fragmented?: boolean;
  useMdhdV1?: boolean;
  trackUdtaTag?: string;
  orionExtradataTail?: boolean;
}

function buildSyntheticMp4(options: SyntheticVideoOptions = {}): Blob {
  const {
    brand = 'isom',
    width = 1080,
    height = 1920,
    rotation = 0,
    codec = 'avc1',
    timescale = 60000,
    sttsEntries = [[600, 1000]],
    videoSampleSizeBytes = 35_000,
    audio = { codec: 'mp4a', channels: 2, sampleRate: 48000, qtVersion: 0 },
    trailingMoov = false,
    mdatBytes = 256,
    mdatMode = 'standard',
    fragmented = false,
    useMdhdV1 = false,
    trackUdtaTag,
    orionExtradataTail = false,
  } = options;

  const ftyp = atom(
    'ftyp',
    Buffer.from(brand, 'ascii'),
    uints(0),
    Buffer.from('mp42', 'ascii'),
  );

  const totalSamples = sttsEntries.reduce((sum, [count]) => sum + count, 0);
  const totalTicks = sttsEntries.reduce(
    (sum, [count, delta]) => sum + count * delta,
    0,
  );

  const mdhd = useMdhdV1
    ? buildMdhdV1(timescale, totalTicks)
    : atom('mdhd', uints(0, 0, 0, timescale, totalTicks));

  const stsd = orionExtradataTail
    ? atom(
        'stsd',
        uints(0, 2),
        buildVideoSampleEntry(codec, width, height),
        buildVideoSampleEntry(codec, width, height),
      )
    : atom('stsd', uints(0, 1), buildVideoSampleEntry(codec, width, height));

  const videoStblChildren = [stsd, buildStts(sttsEntries)];
  if (orionExtradataTail && totalSamples >= 10) {
    videoStblChildren.push(
      atom('stsc', uints(0, 2, 1, 1, 1, totalSamples - 1, 2, 2)),
    );
    const sizes = Array.from({ length: totalSamples }, (_, idx) =>
      idx === totalSamples - 2
        ? 92
        : idx === totalSamples - 1
          ? 47
          : videoSampleSizeBytes,
    );
    videoStblChildren.push(atom('stsz', uints(0, 0, totalSamples, ...sizes)));
  } else if (videoSampleSizeBytes > 0 && totalSamples > 0) {
    videoStblChildren.push(buildStsz(videoSampleSizeBytes, totalSamples));
  }

  const videoTrackChildren = [
    buildTkhd({ width, height, rotation }),
    atom(
      'mdia',
      mdhd,
      atom('hdlr', uints(0, 0), Buffer.from('vide', 'ascii')),
      atom('minf', atom('stbl', ...videoStblChildren)),
    ),
  ];
  if (trackUdtaTag) {
    videoTrackChildren.push(atom('udta', Buffer.from(trackUdtaTag, 'latin1')));
  }
  const videoTrack = atom('trak', ...videoTrackChildren);

  const moovChildren = [
    atom(
      'mvhd',
      uints(0, 0, 0, 1000, Math.round((totalTicks / timescale) * 1000)),
    ),
    videoTrack,
  ];

  if (audio) {
    const audioTrack = atom(
      'trak',
      atom(
        'mdia',
        atom('mdhd', uints(0, 0, 0, audio.sampleRate ?? 48000, 480000)),
        atom('hdlr', uints(0, 0), Buffer.from('soun', 'ascii')),
        atom(
          'minf',
          atom('stbl', atom('stsd', uints(0, 1), buildAudioSampleEntry(audio))),
        ),
      ),
    );
    moovChildren.push(audioTrack);
  }

  if (fragmented) {
    moovChildren.push(atom('mvex'));
  }

  const moov = atom('moov', ...moovChildren);
  const payload = Buffer.alloc(mdatBytes, 0xaa);
  const mdat =
    mdatMode === 'wide64'
      ? atom64('mdat', payload)
      : mdatMode === 'open-ended'
        ? atomOpenEnded('mdat', payload)
        : atom('mdat', payload);

  const parts = trailingMoov ? [ftyp, mdat, moov] : [ftyp, moov, mdat];
  return new Blob([Uint8Array.from(Buffer.concat(parts))], {
    type: brand === 'qt  ' ? 'video/quicktime' : 'video/mp4',
  });
}

describe('MP4 / MOV box inspection', () => {
  it('parses faststart MP4 with video, audio, CFR timing, and stsz video bitrate', async () => {
    // 600 samples at 60fps = 10s; 35,000 bytes/frame = 21 MB video track => 16.8 Mbps
    const blob = buildSyntheticMp4({
      width: 1080,
      height: 1920,
      codec: 'avc1',
      timescale: 60000,
      sttsEntries: [[600, 1000]],
      videoSampleSizeBytes: 35_000,
      trailingMoov: false,
    });

    const report = await inspectVideoBlob(blob, { fileName: 'edit.mp4' });
    expect(report.specs.parsedFromBoxes).toBe(true);
    expect(report.specs.container).toBe('MP4');
    expect(report.specs.faststart).toBe(true);
    expect(report.specs.width).toBe(1080);
    expect(report.specs.height).toBe(1920);
    expect(report.specs.aspectRatioLabel).toBe('9:16');
    expect(report.specs.isVertical916).toBe(true);
    expect(report.specs.fps).toBeCloseTo(60, 2);
    expect(report.specs.frameRateMode).toBe('CFR');
    expect(report.specs.durationSeconds).toBeCloseTo(10, 2);
    expect(report.specs.videoCodecFourCC).toBe('avc1');
    expect(report.specs.videoCodecLabel).toBe('H.264 (AVC)');
    expect(report.specs.videoBitrateBps).toBeCloseTo(16_800_000, -3);
    expect(report.specs.audio).toMatchObject({
      codecFourCC: 'mp4a',
      codecLabel: 'AAC',
      sampleRate: 48000,
      channels: 2,
    });
    expect(report.risk.level).toBe('low');
    expect(report.risk.verdictLabel).toBe('Low Risk');
    expect(report.risk.score).toBe(0);
  });

  it('parses trailing-moov MP4 (mdat before moov) and flags missing faststart', async () => {
    const blob = buildSyntheticMp4({
      trailingMoov: true,
      mdatMode: 'wide64',
      mdatBytes: 1024,
    });

    const report = await inspectVideoBlob(blob, { fileName: 'trailing.mp4' });
    expect(report.specs.faststart).toBe(false);
    expect(report.specs.alreadyPatched).toBe(false);
    expect(report.specs.width).toBe(1080);
    expect(report.specs.height).toBe(1920);
    expect(report.specs.fps).toBeCloseTo(60, 2);
    const containerFinding = report.risk.findings.find(
      (f) => f.category === 'container',
    );
    expect(containerFinding?.status).toBe('warn');
    expect(containerFinding?.title).toContain('missing faststart');
  });

  it('handles open-ended mdat (size === 0) and 64-bit version 1 mdhd', async () => {
    const blob = buildSyntheticMp4({
      mdatMode: 'open-ended',
      useMdhdV1: true,
      timescale: 30000,
      sttsEntries: [[300, 1000]],
    });

    const report = await inspectVideoBlob(blob, { fileName: 'v1.mp4' });
    expect(report.specs.faststart).toBe(true);
    expect(report.specs.fps).toBeCloseTo(30, 2);
    expect(report.specs.durationSeconds).toBeCloseTo(10, 2);
  });

  it('parses QuickTime MOV with HEVC, tkhd 90-degree rotation, and QT v2 PCM audio', async () => {
    const blob = buildSyntheticMp4({
      brand: 'qt  ',
      width: 1920,
      height: 1080,
      rotation: 90,
      codec: 'hvc1',
      audio: { codec: 'lpcm', channels: 2, sampleRate: 48000, qtVersion: 2 },
    });

    const report = await inspectVideoBlob(blob, { fileName: 'iphone.mov' });
    expect(report.specs.container).toBe('MOV');
    expect(report.specs.encodedWidth).toBe(1920);
    expect(report.specs.encodedHeight).toBe(1080);
    expect(report.specs.rotation).toBe(90);
    // Display dimensions should swap to vertical 1080 x 1920!
    expect(report.specs.width).toBe(1080);
    expect(report.specs.height).toBe(1920);
    expect(report.specs.isVertical916).toBe(true);
    expect(report.specs.videoCodecLabel).toBe('HEVC (H.265)');
    expect(report.specs.audio).toMatchObject({
      codecFourCC: 'lpcm',
      codecLabel: 'Uncompressed PCM',
      sampleRate: 48000,
      channels: 2,
    });
    const audioFinding = report.risk.findings.find(
      (f) => f.category === 'audio',
    );
    expect(audioFinding?.status).toBe('warn');
  });

  it('falls back to video element metadata for fragmented MP4 or WebM files', async () => {
    const fragmented = buildSyntheticMp4({
      fragmented: true,
      sttsEntries: [],
      videoSampleSizeBytes: 0,
    });

    const fragReport = await inspectVideoBlob(fragmented, {
      fileName: 'stream.mp4',
      videoElementMeta: { width: 1080, height: 1920, duration: 15 },
    });
    expect(fragReport.specs.fragmented).toBe(true);
    expect(fragReport.specs.durationSeconds).toBe(15);
    expect(fragReport.specs.verifiedWithVideoElement).toBe(true);

    const webmBlob = new Blob([new Uint8Array(5_000_000)], {
      type: 'video/webm',
    });
    const webmReport = await inspectVideoBlob(webmBlob, {
      fileName: 'clip.webm',
      videoElementMeta: { width: 1080, height: 1920, duration: 4 },
    });
    expect(webmReport.specs.container).toBe('WebM');
    expect(webmReport.specs.overallBitrateBps).toBeCloseTo(10_000_000, -3);
    expect(
      webmReport.risk.findings.find((f) => f.category === 'container')?.status,
    ).toBe('fail');
  });

  it('rejects unreadable non-video files when no video element fallback exists', async () => {
    const garbage = new Blob([Buffer.from('not a valid video file at all')], {
      type: 'text/plain',
    });
    await expect(
      inspectVideoBlob(garbage, { fileName: 'notes.txt' }),
    ).rejects.toThrow(/Could not read video metadata/i);
  });

  it('detects already-patched Forge Quality MP4 via udta tag and avoids faststart or 720p warnings', async () => {
    const blob = buildSyntheticMp4({
      width: 1080,
      height: 1920,
      trailingMoov: true,
      trackUdtaTag:
        'TikQuick Quality Method - https://tikquick.online/ - v28 - Orion',
    });

    // Simulate browser <video> element reporting 720x1280 from Orion trailing SPS
    const report = await inspectVideoBlob(blob, {
      fileName: 'Nex 3-forged.mp4',
      videoElementMeta: { width: 720, height: 1280, duration: 10 },
    });

    expect(report.specs.alreadyPatched).toBe(true);
    expect(report.specs.faststart).toBe(false);
    expect(report.specs.width).toBe(1080);
    expect(report.specs.height).toBe(1920);
    expect(report.risk.score).toBe(0);
    expect(report.risk.counts.warn).toBe(0);
    expect(report.risk.counts.fail).toBe(0);
    expect(
      report.risk.findings.find((f) => f.category === 'container')?.status,
    ).toBe('pass');
    expect(
      report.risk.findings.find((f) => f.category === 'resolution')?.status,
    ).toBe('pass');
    expect(report.risk.recommendationHeadline).toBe(
      'Already patched by Forge Quality — ready for TikTok',
    );
  });

  it('detects patched MP4 via trailing extradata stsd/stsc/stsz structure even with 720x1280 header metadata', async () => {
    const blob = buildSyntheticMp4({
      width: 720,
      height: 1280,
      trailingMoov: true,
      orionExtradataTail: true,
    });

    const report = await inspectVideoBlob(blob, {
      fileName: 'patched-no-udta.mp4',
      videoElementMeta: { width: 720, height: 1280, duration: 10 },
    });

    expect(report.specs.alreadyPatched).toBe(true);
    expect(report.risk.score).toBe(0);
    expect(report.risk.counts.warn).toBe(0);
    expect(report.risk.counts.fail).toBe(0);
    expect(
      report.risk.findings.find((f) => f.category === 'container')?.status,
    ).toBe('pass');
    expect(
      report.risk.findings.find((f) => f.category === 'resolution')?.status,
    ).toBe('pass');
    expect(
      report.risk.findings.find((f) => f.category === 'resolution')?.title,
    ).toContain('720 × 1280');
  });
});

describe('FPS and VFR vs CFR detection', () => {
  it('treats 1-tick rounding jitter and a single short final frame as CFR', async () => {
    // 30fps at timescale 1000 alternates 33ms and 34ms
    const jitterBlob = buildSyntheticMp4({
      timescale: 1000,
      sttsEntries: [
        [200, 33],
        [100, 34],
      ],
    });
    const jitterReport = await inspectVideoBlob(jitterBlob, {
      fileName: 'jitter.mp4',
    });
    expect(jitterReport.specs.frameRateMode).toBe('CFR');
    expect(jitterReport.specs.fps).toBeCloseTo(30, 0);

    // Single trimmed final frame
    const trimmedBlob = buildSyntheticMp4({
      timescale: 30000,
      sttsEntries: [
        [299, 1000],
        [1, 500],
      ],
    });
    const trimmedReport = await inspectVideoBlob(trimmedBlob, {
      fileName: 'trimmed.mp4',
    });
    expect(trimmedReport.specs.frameRateMode).toBe('CFR');
  });

  it('detects true Variable Frame Rate (VFR) and computes FPS spread', async () => {
    const vfrBlob = buildSyntheticMp4({
      timescale: 30000,
      sttsEntries: [
        [100, 500], // 60 fps
        [120, 1000], // 30 fps
        [80, 2000], // 15 fps
      ],
    });

    const report = await inspectVideoBlob(vfrBlob, {
      fileName: 'screen-recording.mp4',
    });
    expect(report.specs.frameRateMode).toBe('VFR');
    expect(report.specs.minFps).toBeCloseTo(15, 1);
    expect(report.specs.maxFps).toBeCloseTo(60, 1);
    const fpsFinding = report.risk.findings.find(
      (f) => f.category === 'framerate',
    );
    expect(fpsFinding?.status).toBe('fail');
    expect(fpsFinding?.title).toContain('Variable Frame Rate');
    expect(report.risk.score).toBeGreaterThanOrEqual(28);
  });

  it('flags non-standard odd FPS and high >60 FPS rates', async () => {
    const oddFpsBlob = buildSyntheticMp4({
      timescale: 45000,
      sttsEntries: [[450, 1000]],
    });
    const oddReport = await inspectVideoBlob(oddFpsBlob, {
      fileName: 'odd.mp4',
    });
    expect(oddReport.specs.fps).toBeCloseTo(45, 1);
    expect(oddReport.specs.isStandardFps).toBe(false);
    expect(
      oddReport.risk.findings.find((f) => f.category === 'framerate')?.status,
    ).toBe('warn');

    const highFpsBlob = buildSyntheticMp4({
      timescale: 120000,
      sttsEntries: [[1200, 1000]],
    });
    const highReport = await inspectVideoBlob(highFpsBlob, {
      fileName: 'slowmo-120.mp4',
    });
    expect(highReport.specs.fps).toBeCloseTo(120, 1);
    expect(
      highReport.risk.findings.find((f) => f.category === 'framerate')?.title,
    ).toContain('High frame rate');
  });
});

describe('TikTok compression risk scoring', () => {
  function baseSpecs(overrides: Partial<VideoSpecs> = {}): VideoSpecs {
    return {
      fileName: 'clip.mp4',
      fileSizeBytes: 24 * 1024 * 1024,
      container: 'MP4',
      majorBrand: 'isom',
      faststart: true,
      fragmented: false,
      alreadyPatched: false,
      width: 1080,
      height: 1920,
      encodedWidth: 1080,
      encodedHeight: 1920,
      rotation: 0,
      aspectRatioLabel: '9:16',
      aspectRatioValue: 9 / 16,
      isVertical916: true,
      durationSeconds: 12,
      fps: 60,
      frameRateMode: 'CFR',
      minFps: 60,
      maxFps: 60,
      isStandardFps: true,
      videoCodecFourCC: 'avc1',
      videoCodecLabel: 'H.264 (AVC)',
      overallBitrateBps: 16_000_000,
      videoBitrateBps: 15_700_000,
      audio: {
        codecFourCC: 'mp4a',
        codecLabel: 'AAC',
        sampleRate: 48000,
        channels: 2,
        bitrateBps: 192_000,
      },
      parsedFromBoxes: true,
      verifiedWithVideoElement: true,
      ...overrides,
    };
  }

  it('scores an ideal TikTok vertical export as Low Risk (0)', () => {
    const risk = evaluateCompressionRisk(baseSpecs());
    expect(risk.score).toBe(0);
    expect(risk.level).toBe('low');
    expect(risk.verdictLabel).toBe('Low Risk');
    expect(risk.counts.fail).toBe(0);
    expect(risk.counts.warn).toBe(0);
    expect(risk.counts.pass).toBeGreaterThanOrEqual(7);
  });

  it('scores VFR + missing faststart as Moderate Risk', () => {
    const risk = evaluateCompressionRisk(
      baseSpecs({
        frameRateMode: 'VFR',
        minFps: 24,
        maxFps: 60,
        faststart: false,
      }),
    );
    expect(risk.level).toBe('moderate');
    expect(risk.verdictLabel).toBe('Moderate Risk');
    expect(risk.score).toBeGreaterThanOrEqual(30);
    expect(risk.score).toBeLessThan(60);
  });

  it('scores landscape, sub-1080p, AV1, excessive bitrate, and oversized file as High Risk', () => {
    const risk = evaluateCompressionRisk(
      baseSpecs({
        width: 1280,
        height: 720,
        aspectRatioLabel: '16:9',
        aspectRatioValue: 16 / 9,
        isVertical916: false,
        videoCodecFourCC: 'av01',
        videoCodecLabel: 'AV1',
        videoBitrateBps: 72_000_000,
        overallBitrateBps: 73_000_000,
        fileSizeBytes: 340 * 1024 * 1024,
        faststart: false,
      }),
    );
    expect(risk.level).toBe('high');
    expect(risk.verdictLabel).toBe('High Risk');
    expect(risk.score).toBeGreaterThanOrEqual(60);
    expect(risk.score).toBeLessThanOrEqual(100);
    // Highest severity findings must be sorted first
    expect(risk.findings[0]?.status).toBe('fail');
    expect(risk.findings.at(-1)?.status).toBe('pass');
  });

  it('warns on 4K exports above 1080p and low-bitrate exports', () => {
    const risk4k = evaluateCompressionRisk(
      baseSpecs({
        width: 2160,
        height: 3840,
        videoBitrateBps: 4_000_000,
        overallBitrateBps: 4_200_000,
      }),
    );
    expect(
      risk4k.findings.find((f) => f.category === 'resolution')?.status,
    ).toBe('warn');
    expect(risk4k.findings.find((f) => f.category === 'bitrate')?.status).toBe(
      'warn',
    );
  });
});

describe('formatting helpers', () => {
  it('formats aspect ratios, codecs, sizes, bitrates, fps, and durations', () => {
    expect(describeAspectRatio(1080, 1920)).toMatchObject({
      label: '9:16',
      isVertical916: true,
    });
    expect(describeAspectRatio(1920, 1080)).toMatchObject({
      label: '16:9',
      isVertical916: false,
    });
    expect(describeAspectRatio(1080, 1080)).toMatchObject({
      label: '1:1',
      isVertical916: false,
    });
    expect(formatVideoCodec('avc1')).toBe('H.264 (AVC)');
    expect(formatVideoCodec('hev1')).toBe('HEVC (H.265)');
    expect(formatVideoCodec('av01')).toBe('AV1');
    expect(formatAudioCodec('mp4a')).toBe('AAC');
    expect(formatAudioCodec('opus')).toBe('Opus');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(25 * 1024 * 1024)).toBe('25.0 MB');
    expect(formatBitrateMbps(18_450_000)).toBe('18.4 Mbps');
    expect(formatBitrateMbps(4_500_000)).toBe('4.50 Mbps');
    expect(formatFps(59.995)).toBe('60');
    expect(formatFps(59.94)).toBe('59.94');
    expect(formatFps(29.97)).toBe('29.97');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3661)).toBe('1:01:01');
  });
});
