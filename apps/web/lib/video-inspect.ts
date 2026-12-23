export type ContainerFormat = 'MP4' | 'MOV' | 'WebM' | 'MKV' | 'Unknown';
export type FrameRateMode = 'CFR' | 'VFR' | 'Unknown';
export type RiskLevel = 'low' | 'moderate' | 'high';
export type FindingStatus = 'pass' | 'warn' | 'fail' | 'info';

export type FindingCategory =
  | 'aspect-ratio'
  | 'resolution'
  | 'framerate'
  | 'codec'
  | 'bitrate'
  | 'filesize'
  | 'container'
  | 'audio';

export interface VideoElementMeta {
  width: number;
  height: number;
  duration: number;
}

export interface AudioTrackInfo {
  codecFourCC: string | null;
  codecLabel: string;
  sampleRate: number | null;
  channels: number | null;
  bitrateBps: number | null;
}

export interface VideoSpecs {
  fileName: string;
  fileSizeBytes: number;
  container: ContainerFormat;
  majorBrand: string | null;
  faststart: boolean | null;
  fragmented: boolean;
  alreadyPatched: boolean;
  width: number | null;
  height: number | null;
  encodedWidth: number | null;
  encodedHeight: number | null;
  rotation: 0 | 90 | 180 | 270;
  aspectRatioLabel: string | null;
  aspectRatioValue: number | null;
  isVertical916: boolean | null;
  durationSeconds: number | null;
  fps: number | null;
  frameRateMode: FrameRateMode;
  minFps: number | null;
  maxFps: number | null;
  isStandardFps: boolean | null;
  videoCodecFourCC: string | null;
  videoCodecLabel: string;
  overallBitrateBps: number | null;
  videoBitrateBps: number | null;
  audio: AudioTrackInfo | null;
  parsedFromBoxes: boolean;
  verifiedWithVideoElement: boolean;
}

export interface InspectionFinding {
  id: string;
  category: FindingCategory;
  status: FindingStatus;
  title: string;
  detail: string;
  riskPoints: number;
}

export interface CompressionRiskAssessment {
  score: number;
  level: RiskLevel;
  verdictLabel: 'Low Risk' | 'Moderate Risk' | 'High Risk';
  summary: string;
  recommendationHeadline: string;
  recommendationBody: string;
  findings: InspectionFinding[];
  counts: {
    pass: number;
    warn: number;
    fail: number;
    info: number;
  };
}

export interface VideoInspectionReport {
  specs: VideoSpecs;
  risk: CompressionRiskAssessment;
}

interface Box {
  type: string;
  start: number;
  data: number;
  end: number;
}

interface ParsedBoxMetadata {
  container: ContainerFormat;
  majorBrand: string | null;
  faststart: boolean | null;
  fragmented: boolean;
  alreadyPatched: boolean;
  encodedWidth: number | null;
  encodedHeight: number | null;
  rotation: 0 | 90 | 180 | 270;
  durationSeconds: number | null;
  fps: number | null;
  frameRateMode: FrameRateMode;
  minFps: number | null;
  maxFps: number | null;
  videoCodecFourCC: string | null;
  videoBitrateBps: number | null;
  audio: AudioTrackInfo | null;
}

const MAX_TOP_LEVEL_BOXES = 512;
const MAX_CHILD_BOXES = 2048;
const MAX_MOOV_BYTES = 32 * 1024 * 1024;
const MAX_FTYP_BYTES = 4096;
const MAX_UDTA_SCAN_BYTES = 64 * 1024;
const PATCHED_METADATA_PATTERN =
  /tikquick\s+quality\s+method|tikquick\.online|forge\s+quality/i;

const STANDARD_FPS = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
const HIGH_STANDARD_FPS = [119.88, 120];
const TIKTOK_MOBILE_MAX_BYTES = 287 * 1024 * 1024;
const LARGE_FILE_WARN_BYTES = 150 * 1024 * 1024;

function readFourCC(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

function parseBoxHeader(
  view: DataView,
  start: number,
  parentEnd: number,
  baseOffset = 0,
): Box | null {
  const local = start - baseOffset;
  if (local < 0 || local + 8 > view.byteLength) return null;
  const size32 = view.getUint32(local);
  const type = readFourCC(view, local + 4);
  let header = 8;
  let size: number;

  if (size32 === 1) {
    if (local + 16 > view.byteLength) return null;
    header = 16;
    size = Number(view.getBigUint64(local + 8));
  } else if (size32 === 0) {
    size = parentEnd - start;
  } else {
    size = size32;
  }

  if (
    !Number.isSafeInteger(size) ||
    size < header ||
    start + size > parentEnd
  ) {
    return null;
  }

  return {
    type,
    start,
    data: start + header,
    end: start + size,
  };
}

function readChildren(view: DataView, start: number, end: number): Box[] {
  const result: Box[] = [];
  let cursor = start;
  while (cursor + 8 <= end && result.length < MAX_CHILD_BOXES) {
    const item = parseBoxHeader(view, cursor, end);
    if (!item || item.end <= cursor) break;
    result.push(item);
    cursor = item.end;
  }
  return result;
}

function findBox(boxes: Box[], type: string): Box | undefined {
  return boxes.find((item) => item.type === type);
}

export function formatVideoCodec(fourCC: string | null): string {
  if (!fourCC) return 'Unknown';
  const normalized = fourCC.trim().toLowerCase();
  switch (normalized) {
    case 'avc1':
    case 'avc3':
      return 'H.264 (AVC)';
    case 'hvc1':
    case 'hev1':
      return 'HEVC (H.265)';
    case 'av01':
      return 'AV1';
    case 'vp09':
    case 'vp9':
      return 'VP9';
    case 'vp08':
      return 'VP8';
    case 'mp4v':
      return 'MPEG-4 Part 2';
    case 'apch':
    case 'apcn':
    case 'apcs':
    case 'apco':
    case 'ap4h':
    case 'ap4x':
      return 'Apple ProRes';
    case 'jpeg':
    case 'mjpa':
    case 'mjpb':
      return 'Motion JPEG';
    default:
      return fourCC.trim() || 'Unknown';
  }
}

export function formatAudioCodec(fourCC: string | null): string {
  if (!fourCC) return 'Unknown';
  const normalized = fourCC.trim().toLowerCase();
  switch (normalized) {
    case 'mp4a':
      return 'AAC';
    case 'opus':
      return 'Opus';
    case 'ac-3':
      return 'AC-3 (Dolby Digital)';
    case 'ec-3':
      return 'E-AC-3 (Dolby Digital Plus)';
    case 'alac':
      return 'Apple Lossless (ALAC)';
    case '.mp3':
    case 'mp3':
      return 'MP3';
    case 'flac':
      return 'FLAC';
    case 'lpcm':
    case 'sowt':
    case 'twos':
    case 'in24':
    case 'in32':
    case 'fl32':
    case 'fl64':
    case 'raw':
      return 'Uncompressed PCM';
    default:
      return fourCC.trim() || 'Unknown';
  }
}

function containerFromFilename(
  fileName: string,
  mimeType = '',
): ContainerFormat {
  const lower = fileName.toLowerCase();
  const mime = mimeType.toLowerCase();
  if (lower.endsWith('.mov') || mime === 'video/quicktime') return 'MOV';
  if (
    lower.endsWith('.mp4') ||
    lower.endsWith('.m4v') ||
    mime === 'video/mp4'
  ) {
    return 'MP4';
  }
  if (lower.endsWith('.webm') || mime === 'video/webm') return 'WebM';
  if (lower.endsWith('.mkv') || mime === 'video/x-matroska') return 'MKV';
  return 'Unknown';
}

function containerFromBrands(
  majorBrand: string | null,
  compatibleBrands: string[],
  fileName: string,
  mimeType: string,
): ContainerFormat {
  if (majorBrand === 'qt  ' || majorBrand?.toLowerCase().startsWith('qt')) {
    return 'MOV';
  }
  const mp4Brands = new Set([
    'isom',
    'iso2',
    'iso3',
    'iso4',
    'iso5',
    'iso6',
    'mp41',
    'mp42',
    'avc1',
    'm4v ',
    'm4a ',
    'f4v ',
    'msnv',
    'dash',
  ]);
  if (majorBrand && mp4Brands.has(majorBrand.toLowerCase())) {
    return 'MP4';
  }
  if (compatibleBrands.some((brand) => brand === 'qt  ')) return 'MOV';
  if (compatibleBrands.some((brand) => mp4Brands.has(brand.toLowerCase()))) {
    return 'MP4';
  }
  return containerFromFilename(fileName, mimeType);
}

function parseMvhdDuration(view: DataView, mvhd: Box): number | null {
  if (mvhd.end - mvhd.data < 20) return null;
  const version = view.getUint8(mvhd.data);
  if (version === 0) {
    const timescale = view.getUint32(mvhd.data + 12);
    const duration = view.getUint32(mvhd.data + 16);
    if (!timescale || !duration || duration === 0xffffffff) return null;
    return duration / timescale;
  }
  if (version === 1 && mvhd.end - mvhd.data >= 32) {
    const timescale = view.getUint32(mvhd.data + 20);
    const duration = Number(view.getBigUint64(mvhd.data + 24));
    if (!timescale || !duration || !Number.isSafeInteger(duration)) return null;
    return duration / timescale;
  }
  return null;
}

function parseTkhd(
  view: DataView,
  tkhd: Box,
): {
  width: number | null;
  height: number | null;
  rotation: 0 | 90 | 180 | 270;
} {
  if (tkhd.end - tkhd.data < 84) {
    return { width: null, height: null, rotation: 0 };
  }
  const version = view.getUint8(tkhd.data);
  const matrixOffset = version === 1 ? tkhd.data + 52 : tkhd.data + 40;
  const widthOffset = version === 1 ? tkhd.data + 88 : tkhd.data + 76;
  const heightOffset = version === 1 ? tkhd.data + 92 : tkhd.data + 80;

  if (heightOffset + 4 > tkhd.end) {
    return { width: null, height: null, rotation: 0 };
  }

  const a = view.getInt32(matrixOffset) / 65536;
  const b = view.getInt32(matrixOffset + 4) / 65536;
  let rotation: 0 | 90 | 180 | 270 = 0;
  if (a !== 0 || b !== 0) {
    const rawAngle = Math.round((Math.atan2(b, a) * 180) / Math.PI);
    const normalized = ((rawAngle % 360) + 360) % 360;
    if (normalized >= 45 && normalized < 135) rotation = 90;
    else if (normalized >= 135 && normalized < 225) rotation = 180;
    else if (normalized >= 225 && normalized < 315) rotation = 270;
  }

  const rawWidth = view.getUint32(widthOffset) / 65536;
  const rawHeight = view.getUint32(heightOffset) / 65536;
  const width = rawWidth > 0 ? Math.round(rawWidth) : null;
  const height = rawHeight > 0 ? Math.round(rawHeight) : null;
  return { width, height, rotation };
}

function parseMdhd(
  view: DataView,
  mdhd: Box,
): { timescale: number | null; durationSeconds: number | null } {
  if (mdhd.end - mdhd.data < 20) {
    return { timescale: null, durationSeconds: null };
  }
  const version = view.getUint8(mdhd.data);
  if (version === 0) {
    const timescale = view.getUint32(mdhd.data + 12);
    const duration = view.getUint32(mdhd.data + 16);
    return {
      timescale: timescale || null,
      durationSeconds:
        timescale && duration && duration !== 0xffffffff
          ? duration / timescale
          : null,
    };
  }
  if (version === 1 && mdhd.end - mdhd.data >= 32) {
    const timescale = view.getUint32(mdhd.data + 20);
    const duration = Number(view.getBigUint64(mdhd.data + 24));
    return {
      timescale: timescale || null,
      durationSeconds:
        timescale && duration && Number.isSafeInteger(duration)
          ? duration / timescale
          : null,
    };
  }
  return { timescale: null, durationSeconds: null };
}

function parseStszTotalBytes(view: DataView, stsz: Box): number | null {
  if (stsz.end - stsz.data < 12) return null;
  const constantSize = view.getUint32(stsz.data + 4);
  const sampleCount = view.getUint32(stsz.data + 8);
  if (sampleCount === 0) return null;
  if (constantSize > 0) {
    return constantSize * sampleCount;
  }
  const availableEntries = Math.floor((stsz.end - (stsz.data + 12)) / 4);
  const count = Math.min(sampleCount, availableEntries);
  if (count === 0) return null;
  let total = 0;
  for (let i = 0; i < count; i++) {
    total += view.getUint32(stsz.data + 12 + i * 4);
  }
  return total > 0 ? total : null;
}

function analyzeStts(
  view: DataView,
  stts: Box,
  timescale: number | null,
): {
  fps: number | null;
  durationSeconds: number | null;
  frameRateMode: FrameRateMode;
  minFps: number | null;
  maxFps: number | null;
} {
  if (!timescale || stts.end - stts.data < 8) {
    return {
      fps: null,
      durationSeconds: null,
      frameRateMode: 'Unknown',
      minFps: null,
      maxFps: null,
    };
  }

  const declaredEntries = view.getUint32(stts.data + 4);
  const maxEntries = Math.floor((stts.end - (stts.data + 8)) / 8);
  const entryCount = Math.min(declaredEntries, maxEntries);

  let totalSamples = 0;
  let totalTicks = 0;
  const deltaCounts = new Map<number, number>();

  for (let i = 0; i < entryCount; i++) {
    const offset = stts.data + 8 + i * 8;
    const count = view.getUint32(offset);
    const delta = view.getUint32(offset + 4);
    if (!count || !delta) continue;
    totalSamples += count;
    totalTicks += count * delta;
    deltaCounts.set(delta, (deltaCounts.get(delta) ?? 0) + count);
  }

  if (totalSamples === 0 || totalTicks === 0) {
    return {
      fps: null,
      durationSeconds: null,
      frameRateMode: 'Unknown',
      minFps: null,
      maxFps: null,
    };
  }

  const durationSeconds = totalTicks / timescale;
  const fps = totalSamples / durationSeconds;
  if (!Number.isFinite(fps) || fps <= 0 || fps > 1000) {
    return {
      fps: null,
      durationSeconds: Number.isFinite(durationSeconds)
        ? durationSeconds
        : null,
      frameRateMode: 'Unknown',
      minFps: null,
      maxFps: null,
    };
  }

  if (deltaCounts.size <= 1) {
    return {
      fps,
      durationSeconds,
      frameRateMode: 'CFR',
      minFps: fps,
      maxFps: fps,
    };
  }

  let modeDelta = 0;
  let modeCount = -1;
  for (const [delta, count] of deltaCounts) {
    if (count > modeCount) {
      modeCount = count;
      modeDelta = delta;
    }
  }

  // Tolerate 1-2 tick rounding jitter (e.g., 33/34ms at timescale 1000 or 3003/3004 at 90000)
  // and single truncated trailing frames.
  const deltaTolerance = Math.max(2, modeDelta * 0.05);
  let deviatingSamples = 0;
  const significantDeltas: number[] = [];
  const minSignificantShare = totalSamples < 50 ? 0.05 : 0.02;

  for (const [delta, count] of deltaCounts) {
    if (Math.abs(delta - modeDelta) > deltaTolerance) {
      deviatingSamples += count;
    }
    if (count >= 2 && count / totalSamples >= minSignificantShare) {
      significantDeltas.push(delta);
    }
  }

  const isVfr = deviatingSamples >= 2 && deviatingSamples / totalSamples > 0.02;

  let minFps = fps;
  let maxFps = fps;
  if (isVfr && significantDeltas.length > 0) {
    const largestDelta = Math.max(...significantDeltas);
    const smallestDelta = Math.min(...significantDeltas);
    minFps = timescale / largestDelta;
    maxFps = timescale / smallestDelta;
  }

  return {
    fps,
    durationSeconds,
    frameRateMode: isVfr ? 'VFR' : 'CFR',
    minFps,
    maxFps,
  };
}

function readLatin1Snippet(
  view: DataView,
  start: number,
  end: number,
  maxBytes = MAX_UDTA_SCAN_BYTES,
): string {
  const len = Math.min(Math.max(0, end - start), maxBytes);
  if (len === 0) return '';
  const bytes = new Uint8Array(view.buffer, view.byteOffset + start, len);
  let out = '';
  for (let i = 0; i < bytes.length; i += 4096) {
    out += String.fromCharCode(...bytes.subarray(i, i + 4096));
  }
  return out;
}

function hasPatchedUdtaSignature(view: DataView, boxes: Box[]): boolean {
  for (const box of boxes) {
    if (box.type !== 'udta') continue;
    const text = readLatin1Snippet(view, box.data, box.end);
    if (PATCHED_METADATA_PATTERN.test(text)) {
      return true;
    }
  }
  return false;
}

function hasTrailingExtradataPatchStructure(
  view: DataView,
  stblBoxes: Box[],
): boolean {
  const stsd = findBox(stblBoxes, 'stsd');
  const stsc = findBox(stblBoxes, 'stsc');
  const stsz = findBox(stblBoxes, 'stsz');
  if (!stsd || !stsc || !stsz) return false;
  if (
    stsd.end - stsd.data < 8 ||
    stsc.end - stsc.data < 20 ||
    stsz.end - stsz.data < 12
  ) {
    return false;
  }

  const stsdEntries = readChildren(view, stsd.data + 8, stsd.end);
  if (stsdEntries.length < 2) return false;
  const firstCodec = stsdEntries[0]?.type.trim().toLowerCase();
  const secondCodec = stsdEntries[1]?.type.trim().toLowerCase();
  const isVideoPatchCodec =
    firstCodec === 'avc1' ||
    firstCodec === 'avc3' ||
    firstCodec === 'hvc1' ||
    firstCodec === 'hev1';
  if (!isVideoPatchCodec || firstCodec !== secondCodec) return false;

  const declaredStsc = view.getUint32(stsc.data + 4);
  const maxStsc = Math.floor((stsc.end - (stsc.data + 8)) / 12);
  const stscCount = Math.min(declaredStsc, maxStsc);
  if (stscCount < 2) return false;

  const firstSdi = view.getUint32(stsc.data + 8 + 8);
  const lastOffset = stsc.data + 8 + (stscCount - 1) * 12;
  const lastSpc = view.getUint32(lastOffset + 4);
  const lastSdi = view.getUint32(lastOffset + 8);
  if (firstSdi !== 1 || lastSdi < 2 || lastSpc < 1 || lastSpc > 8) {
    return false;
  }

  const constantSize = view.getUint32(stsz.data + 4);
  const sampleCount = view.getUint32(stsz.data + 8);
  if (constantSize !== 0 || sampleCount < 10) return false;
  const availableSizes = Math.floor((stsz.end - (stsz.data + 12)) / 4);
  if (availableSizes < sampleCount) return false;

  const tailCheck = Math.min(lastSpc, 4);
  for (let i = sampleCount - tailCheck; i < sampleCount; i++) {
    const sampleBytes = view.getUint32(stsz.data + 12 + i * 4);
    if (sampleBytes === 0 || sampleBytes > 256) return false;
  }
  return true;
}

function parseMoov(
  view: DataView,
  moov: Box,
  container: ContainerFormat,
  majorBrand: string | null,
  faststart: boolean | null,
): ParsedBoxMetadata {
  const movieBoxes = readChildren(view, moov.data, moov.end);
  const fragmented = movieBoxes.some((b) => b.type === 'mvex');
  const mvhd = findBox(movieBoxes, 'mvhd');
  const mvhdDuration = mvhd ? parseMvhdDuration(view, mvhd) : null;

  let alreadyPatched = hasPatchedUdtaSignature(view, movieBoxes);
  let encodedWidth: number | null = null;
  let encodedHeight: number | null = null;
  let rotation: 0 | 90 | 180 | 270 = 0;
  let videoDuration: number | null = null;
  let fps: number | null = null;
  let frameRateMode: FrameRateMode = 'Unknown';
  let minFps: number | null = null;
  let maxFps: number | null = null;
  let videoCodecFourCC: string | null = null;
  let videoBitrateBps: number | null = null;
  let audio: AudioTrackInfo | null = null;

  for (const track of movieBoxes.filter((b) => b.type === 'trak')) {
    const trackBoxes = readChildren(view, track.data, track.end);
    if (!alreadyPatched && hasPatchedUdtaSignature(view, trackBoxes)) {
      alreadyPatched = true;
    }
    const mdia = findBox(trackBoxes, 'mdia');
    if (!mdia) continue;

    const mediaBoxes = readChildren(view, mdia.data, mdia.end);
    const hdlr = findBox(mediaBoxes, 'hdlr');
    if (!hdlr || hdlr.end - hdlr.data < 12) continue;
    const handler = readFourCC(view, hdlr.data + 8);

    const mdhd = findBox(mediaBoxes, 'mdhd');
    const mdhdInfo = mdhd
      ? parseMdhd(view, mdhd)
      : { timescale: null, durationSeconds: null };

    const minf = findBox(mediaBoxes, 'minf');
    const stbl = minf
      ? findBox(readChildren(view, minf.data, minf.end), 'stbl')
      : undefined;
    const stblBoxes = stbl ? readChildren(view, stbl.data, stbl.end) : [];

    if (handler === 'vide' && !videoCodecFourCC) {
      if (
        !alreadyPatched &&
        hasTrailingExtradataPatchStructure(view, stblBoxes)
      ) {
        alreadyPatched = true;
      }
      const tkhd = findBox(trackBoxes, 'tkhd');
      const tkhdInfo = tkhd
        ? parseTkhd(view, tkhd)
        : { width: null, height: null, rotation: 0 as const };
      rotation = tkhdInfo.rotation;

      const stsd = findBox(stblBoxes, 'stsd');
      if (stsd && stsd.end - stsd.data >= 8) {
        const entries = readChildren(view, stsd.data + 8, stsd.end);
        const first = entries[0];
        if (first) {
          videoCodecFourCC = first.type;
          if (first.end - first.data >= 28) {
            const w = view.getUint16(first.data + 24);
            const h = view.getUint16(first.data + 26);
            if (w > 0 && h > 0) {
              encodedWidth = w;
              encodedHeight = h;
            }
          }
        }
      }

      if (!encodedWidth || !encodedHeight) {
        encodedWidth = tkhdInfo.width;
        encodedHeight = tkhdInfo.height;
      }

      const stts = findBox(stblBoxes, 'stts');
      const timing = stts
        ? analyzeStts(view, stts, mdhdInfo.timescale)
        : {
            fps: null,
            durationSeconds: null,
            frameRateMode: 'Unknown' as const,
            minFps: null,
            maxFps: null,
          };

      fps = timing.fps;
      frameRateMode = timing.frameRateMode;
      minFps = timing.minFps;
      maxFps = timing.maxFps;
      videoDuration =
        timing.durationSeconds ?? mdhdInfo.durationSeconds ?? mvhdDuration;

      const stsz = findBox(stblBoxes, 'stsz');
      const trackBytes = stsz ? parseStszTotalBytes(view, stsz) : null;
      if (trackBytes && videoDuration && videoDuration > 0) {
        videoBitrateBps = (trackBytes * 8) / videoDuration;
      }
    } else if (handler === 'soun' && !audio) {
      let codecFourCC: string | null = null;
      let sampleRate: number | null = null;
      let channels: number | null = null;

      const stsd = findBox(stblBoxes, 'stsd');
      if (stsd && stsd.end - stsd.data >= 8) {
        const entries = readChildren(view, stsd.data + 8, stsd.end);
        const first = entries[0];
        if (first) {
          codecFourCC = first.type;
          if (first.end - first.data >= 28) {
            const qtVersion = view.getUint16(first.data + 8);
            if (qtVersion === 2 && first.end - first.data >= 44) {
              const rate = Math.round(view.getFloat64(first.data + 32));
              const ch = view.getUint32(first.data + 40);
              if (rate >= 8000 && rate <= 384000) sampleRate = rate;
              if (ch > 0 && ch <= 32) channels = ch;
            } else {
              const ch = view.getUint16(first.data + 16);
              const rate = view.getUint32(first.data + 24) >>> 16;
              if (rate >= 8000 && rate <= 384000) sampleRate = rate;
              if (ch > 0 && ch <= 32) channels = ch;
            }
          }
        }
      }

      if (
        !sampleRate &&
        mdhdInfo.timescale &&
        mdhdInfo.timescale >= 8000 &&
        mdhdInfo.timescale <= 384000
      ) {
        sampleRate = mdhdInfo.timescale;
      }

      const audioDuration = mdhdInfo.durationSeconds ?? mvhdDuration;
      const stsz = findBox(stblBoxes, 'stsz');
      const audioBytes = stsz ? parseStszTotalBytes(view, stsz) : null;
      const bitrateBps =
        audioBytes && audioDuration && audioDuration > 0
          ? (audioBytes * 8) / audioDuration
          : null;

      audio = {
        codecFourCC,
        codecLabel: formatAudioCodec(codecFourCC),
        sampleRate,
        channels,
        bitrateBps,
      };
    }
  }

  return {
    container,
    majorBrand,
    faststart,
    fragmented,
    alreadyPatched,
    encodedWidth,
    encodedHeight,
    rotation,
    durationSeconds: videoDuration ?? mvhdDuration,
    fps,
    frameRateMode,
    minFps,
    maxFps,
    videoCodecFourCC,
    videoBitrateBps,
    audio,
  };
}

async function parseIsoBmffBlob(
  blob: Blob,
  fileName: string,
  mimeType: string,
): Promise<ParsedBoxMetadata | null> {
  if (blob.size < 16) return null;

  const topLevelBoxes: Box[] = [];
  let cursor = 0;

  while (
    cursor + 8 <= blob.size &&
    topLevelBoxes.length < MAX_TOP_LEVEL_BOXES
  ) {
    const headerBuffer = await blob.slice(cursor, cursor + 16).arrayBuffer();
    const headerView = new DataView(headerBuffer);
    const item = parseBoxHeader(headerView, cursor, blob.size, cursor);
    if (!item || item.end <= cursor) break;
    topLevelBoxes.push(item);
    cursor = item.end;
  }

  const ftyp = findBox(topLevelBoxes, 'ftyp');
  const moov = findBox(topLevelBoxes, 'moov');
  const firstMdat = findBox(topLevelBoxes, 'mdat');

  if (!ftyp && !moov) {
    return null;
  }

  let majorBrand: string | null = null;
  const compatibleBrands: string[] = [];

  if (ftyp && ftyp.end - ftyp.data >= 4) {
    const ftypLength = Math.min(ftyp.end - ftyp.start, MAX_FTYP_BYTES);
    const ftypBuffer = await blob
      .slice(ftyp.start, ftyp.start + ftypLength)
      .arrayBuffer();
    const ftypView = new DataView(ftypBuffer);
    const payloadOffset = ftyp.data - ftyp.start;
    if (payloadOffset + 4 <= ftypView.byteLength) {
      majorBrand = readFourCC(ftypView, payloadOffset);
    }
    for (
      let pos = payloadOffset + 8;
      pos + 4 <= ftypView.byteLength;
      pos += 4
    ) {
      compatibleBrands.push(readFourCC(ftypView, pos));
    }
  }

  const container = containerFromBrands(
    majorBrand,
    compatibleBrands,
    fileName,
    mimeType,
  );
  const faststart = moov && firstMdat ? moov.start < firstMdat.start : null;

  if (!moov || moov.end - moov.start > MAX_MOOV_BYTES) {
    return {
      container,
      majorBrand,
      faststart,
      fragmented: false,
      alreadyPatched: false,
      encodedWidth: null,
      encodedHeight: null,
      rotation: 0,
      durationSeconds: null,
      fps: null,
      frameRateMode: 'Unknown',
      minFps: null,
      maxFps: null,
      videoCodecFourCC: null,
      videoBitrateBps: null,
      audio: null,
    };
  }

  const moovBuffer = await blob.slice(moov.start, moov.end).arrayBuffer();
  const moovView = new DataView(moovBuffer);
  const localMoov = parseBoxHeader(moovView, 0, moovBuffer.byteLength);
  if (!localMoov) return null;

  return parseMoov(moovView, localMoov, container, majorBrand, faststart);
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function describeAspectRatio(
  width: number | null,
  height: number | null,
): {
  label: string | null;
  value: number | null;
  isVertical916: boolean | null;
} {
  if (!width || !height || width <= 0 || height <= 0) {
    return { label: null, value: null, isVertical916: null };
  }

  const ratio = width / height;
  const known: Array<{ target: number; label: string }> = [
    { target: 9 / 16, label: '9:16' },
    { target: 16 / 9, label: '16:9' },
    { target: 4 / 5, label: '4:5' },
    { target: 5 / 4, label: '5:4' },
    { target: 1, label: '1:1' },
    { target: 3 / 4, label: '3:4' },
    { target: 4 / 3, label: '4:3' },
    { target: 2 / 3, label: '2:3' },
    { target: 9 / 19.5, label: '9:19.5' },
    { target: 9 / 20, label: '9:20' },
    { target: 21 / 9, label: '21:9' },
  ];

  const isVertical916 = Math.abs(ratio - 9 / 16) / (9 / 16) <= 0.03;

  for (const item of known) {
    if (Math.abs(ratio - item.target) / item.target <= 0.025) {
      return { label: item.label, value: ratio, isVertical916 };
    }
  }

  const divisor = gcd(width, height);
  const rw = Math.round(width / divisor);
  const rh = Math.round(height / divisor);
  if (rw <= 32 && rh <= 32) {
    return { label: `${rw}:${rh}`, value: ratio, isVertical916 };
  }

  return { label: `${ratio.toFixed(2)}:1`, value: ratio, isVertical916 };
}

export function isStandardFrameRate(fps: number | null): boolean | null {
  if (!fps || !Number.isFinite(fps)) return null;
  return STANDARD_FPS.some((rate) => Math.abs(fps - rate) <= 0.6);
}

function isHighStandardFrameRate(fps: number): boolean {
  return HIGH_STANDARD_FPS.some((rate) => Math.abs(fps - rate) <= 1.2);
}

export function formatFps(fps: number): string {
  const nearestInt = Math.round(fps);
  if (Math.abs(fps - nearestInt) < 0.015) return `${nearestInt}`;
  return fps.toFixed(2).replace(/\.?0+$/, '');
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

export function formatBitrateMbps(bps: number): string {
  const mbps = bps / 1_000_000;
  if (mbps >= 100) return `${mbps.toFixed(0)} Mbps`;
  if (mbps >= 10) return `${mbps.toFixed(1)} Mbps`;
  return `${mbps.toFixed(2)} Mbps`;
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function evaluateCompressionRisk(
  specs: VideoSpecs,
): CompressionRiskAssessment {
  const findings: InspectionFinding[] = [];

  // 1. Aspect Ratio (9:16 vertical is TikTok native)
  if (specs.width && specs.height) {
    if (specs.isVertical916) {
      findings.push({
        id: 'aspect-ratio',
        category: 'aspect-ratio',
        status: 'pass',
        title: `Native 9:16 vertical (${specs.aspectRatioLabel})`,
        detail:
          'Matches TikTok’s full-screen vertical feed without cropping or letterboxing.',
        riskPoints: 0,
      });
    } else {
      const orientation =
        specs.width > specs.height
          ? 'landscape'
          : specs.width === specs.height
            ? 'square'
            : 'non-standard vertical';
      findings.push({
        id: 'aspect-ratio',
        category: 'aspect-ratio',
        status: 'fail',
        title: `Non-9:16 aspect ratio (${specs.aspectRatioLabel ?? 'custom'}, ${orientation})`,
        detail:
          'TikTok scales or reframes non-9:16 videos and applies heavier compression to non-native layouts. Export at 9:16 (e.g. 1080 × 1920) when possible.',
        riskPoints: 25,
      });
    }
  }

  // 2. Resolution
  if (specs.width && specs.height) {
    const shortEdge = Math.min(specs.width, specs.height);
    const longEdge = Math.max(specs.width, specs.height);
    if (shortEdge >= 1070 && shortEdge <= 1100 && longEdge <= 2000) {
      findings.push({
        id: 'resolution',
        category: 'resolution',
        status: 'pass',
        title: `1080p target resolution (${specs.width} × ${specs.height})`,
        detail:
          'Matches TikTok’s standard HD playback tier with minimal forced rescaling.',
        riskPoints: 0,
      });
    } else if (specs.alreadyPatched && shortEdge < 1070) {
      findings.push({
        id: 'resolution',
        category: 'resolution',
        status: 'pass',
        title: `Forge Quality header metadata (${specs.width} × ${specs.height} container signal)`,
        detail: `Container header intentionally reports ${specs.width} × ${specs.height} as part of Forge Quality’s upload protection — your full-resolution frames remain intact inside the stream.`,
        riskPoints: 0,
      });
    } else if (shortEdge < 1070) {
      findings.push({
        id: 'resolution',
        category: 'resolution',
        status: 'fail',
        title: `Below 1080p (${specs.width} × ${specs.height})`,
        detail:
          'Sub-1080p uploads look noticeably softer after TikTok’s transcode and may miss TikTok’s higher-bitrate 1080p playback tier.',
        riskPoints: 18,
      });
    } else if (specs.alreadyPatched) {
      findings.push({
        id: 'resolution',
        category: 'resolution',
        status: 'pass',
        title: `High-resolution Forge Quality export (${specs.width} × ${specs.height})`,
        detail:
          'Already prepared by Forge Quality for high-resolution TikTok upload.',
        riskPoints: 0,
      });
    } else {
      findings.push({
        id: 'resolution',
        category: 'resolution',
        status: 'warn',
        title: `Above 1080p (${specs.width} × ${specs.height})`,
        detail:
          'Raw 1440p/4K uploads are aggressively downscaled and re-encoded by TikTok unless prepared first. Forge Quality Premium supports up to 4K exports.',
        riskPoints: 15,
      });
    }
  }

  // 3. Frame Rate & VFR vs CFR
  if (specs.frameRateMode === 'VFR') {
    const rangeCopy =
      specs.minFps && specs.maxFps && Math.abs(specs.maxFps - specs.minFps) >= 1
        ? ` (fluctuating ${formatFps(specs.minFps)}–${formatFps(specs.maxFps)} fps)`
        : '';
    findings.push({
      id: 'framerate',
      category: 'framerate',
      status: 'fail',
      title: `Variable Frame Rate (VFR) detected${rangeCopy}`,
      detail:
        'VFR files (common from phone cameras and screen recorders) force TikTok into a full frame-pacing re-encode, often causing micro-stutter, audio drift, and harsher compression.',
      riskPoints: 28,
    });
  } else if (specs.fps) {
    const fpsText = `${formatFps(specs.fps)} fps`;
    if (specs.isStandardFps) {
      findings.push({
        id: 'framerate',
        category: 'framerate',
        status: 'pass',
        title: `Constant ${fpsText} (CFR)`,
        detail:
          'Clean constant frame rate at a standard TikTok cadence (24–60 fps).',
        riskPoints: 0,
      });
    } else if (specs.fps > 60.8) {
      const highStandard = isHighStandardFrameRate(specs.fps);
      findings.push({
        id: 'framerate',
        category: 'framerate',
        status: 'warn',
        title: `High frame rate (${fpsText}${highStandard ? ' CFR' : ''})`,
        detail:
          'Raw uploads above 60 fps are typically down-converted by TikTok’s standard pipeline. Forge Quality Premium handles up to 120 fps workflows.',
        riskPoints: 16,
      });
    } else {
      findings.push({
        id: 'framerate',
        category: 'framerate',
        status: 'warn',
        title: `Non-standard frame rate (${fpsText})`,
        detail:
          'Odd frame rates trigger frame-rate resampling on TikTok. Exporting at a constant 30 or 60 fps avoids extra re-encoding.',
        riskPoints: 15,
      });
    }
  } else {
    findings.push({
      id: 'framerate',
      category: 'framerate',
      status: 'info',
      title: 'Frame rate unavailable',
      detail:
        'Could not read sample timing (`stts`) from this container to confirm CFR vs VFR.',
      riskPoints: 5,
    });
  }

  // 4. Video Codec
  const codec = specs.videoCodecFourCC?.trim().toLowerCase() ?? null;
  if (codec === 'avc1' || codec === 'avc3') {
    findings.push({
      id: 'codec',
      category: 'codec',
      status: 'pass',
      title: `H.264 video codec (${specs.videoCodecFourCC})`,
      detail:
        'Universally supported by TikTok and Forge Quality with the smoothest ingest compatibility.',
      riskPoints: 0,
    });
  } else if (codec === 'hvc1' || codec === 'hev1') {
    findings.push({
      id: 'codec',
      category: 'codec',
      status: 'pass',
      title: `HEVC / H.265 video codec (${specs.videoCodecFourCC})`,
      detail:
        'High-efficiency codec supported by TikTok and Forge Quality. Keep H.264 as a fallback if you notice browser playback issues.',
      riskPoints: 0,
    });
  } else if (codec) {
    findings.push({
      id: 'codec',
      category: 'codec',
      status: 'fail',
      title: `Non-standard video codec (${specs.videoCodecLabel} · ${specs.videoCodecFourCC})`,
      detail:
        'TikTok expects H.264 or H.265 (HEVC). Other codecs like AV1, VP9, or ProRes always trigger a heavy server transcode or fail ingest.',
      riskPoints: 28,
    });
  } else {
    findings.push({
      id: 'codec',
      category: 'codec',
      status: 'info',
      title: 'Video codec could not be identified',
      detail:
        'Container headers did not expose a standard MP4/MOV video sample entry. Use MP4 or MOV with H.264 or HEVC.',
      riskPoints: 10,
    });
  }

  // 5. Bitrate
  const effectiveBitrate = specs.videoBitrateBps ?? specs.overallBitrateBps;
  if (effectiveBitrate && effectiveBitrate > 0) {
    const mbps = effectiveBitrate / 1_000_000;
    const shortEdge =
      specs.width && specs.height ? Math.min(specs.width, specs.height) : 1080;
    const isHighRes = shortEdge > 1100;
    const maxRecommendedMbps = isHighRes ? 60 : 40;
    const warnHighMbps = isHighRes ? 45 : 30;
    const minHealthyMbps = shortEdge < 1070 ? 3 : 6;

    if (mbps > maxRecommendedMbps) {
      findings.push({
        id: 'bitrate',
        category: 'bitrate',
        status: 'fail',
        title: `Excessive bitrate (${formatBitrateMbps(effectiveBitrate)})`,
        detail: `Bitrate is far above TikTok’s sweet spot (10–${isHighRes ? 45 : 30} Mbps). Very high bitrates trigger aggressive bitrate slashing during upload processing.`,
        riskPoints: 22,
      });
    } else if (mbps > warnHighMbps) {
      findings.push({
        id: 'bitrate',
        category: 'bitrate',
        status: 'warn',
        title: `High bitrate (${formatBitrateMbps(effectiveBitrate)})`,
        detail:
          'Rich source detail, though TikTok’s standard uploader may trim bitrate sharply without pre-upload optimization.',
        riskPoints: 10,
      });
    } else if (mbps < minHealthyMbps) {
      findings.push({
        id: 'bitrate',
        category: 'bitrate',
        status: 'warn',
        title: `Low source bitrate (${formatBitrateMbps(effectiveBitrate)})`,
        detail:
          'This file is already heavily compressed. Re-uploading a low-bitrate export increases visible banding and blockiness.',
        riskPoints: 14,
      });
    } else {
      findings.push({
        id: 'bitrate',
        category: 'bitrate',
        status: 'pass',
        title: `Healthy bitrate (${formatBitrateMbps(effectiveBitrate)})`,
        detail:
          'Sits cleanly in the sweet spot for preserving sharpness without triggering unnecessary size throttling.',
        riskPoints: 0,
      });
    }
  }

  // 6. File Size
  if (specs.fileSizeBytes > TIKTOK_MOBILE_MAX_BYTES) {
    findings.push({
      id: 'filesize',
      category: 'filesize',
      status: 'fail',
      title: `Very large file (${formatBytes(specs.fileSizeBytes)})`,
      detail: specs.alreadyPatched
        ? 'Exceeds TikTok’s ~287 MB mobile app upload ceiling. Upload via TikTok on desktop/web, or re-patch your original unpatched source with re-encoding enabled if posting from mobile.'
        : 'Exceeds TikTok’s ~287 MB mobile upload ceiling and invites aggressive server-side compression. Consider optimizing or enabling re-encoding in Forge Quality.',
      riskPoints: 24,
    });
  } else if (specs.fileSizeBytes > LARGE_FILE_WARN_BYTES) {
    findings.push({
      id: 'filesize',
      category: 'filesize',
      status: 'warn',
      title: `Large file size (${formatBytes(specs.fileSizeBytes)})`,
      detail: specs.alreadyPatched
        ? 'Larger files upload most reliably on TikTok web or a fast Wi-Fi connection.'
        : 'Larger files are more likely to be compressed heavily on mobile uploads. Note: Forge Quality Free supports up to 70 MB and Premium supports up to 400 MB.',
      riskPoints: 10,
    });
  } else {
    findings.push({
      id: 'filesize',
      category: 'filesize',
      status: 'pass',
      title: `Upload-friendly file size (${formatBytes(specs.fileSizeBytes)})`,
      detail:
        specs.fileSizeBytes <= 70_000_000
          ? 'Well within TikTok upload limits and fits Forge Quality’s Free tier (up to 70 MB).'
          : 'Well within TikTok upload limits (and within Forge Quality Premium’s 400 MB limit).',
      riskPoints: 0,
    });
  }

  // 7. Container & Faststart
  if (specs.container !== 'MP4' && specs.container !== 'MOV') {
    findings.push({
      id: 'container',
      category: 'container',
      status: 'fail',
      title: `Unsupported container (${specs.container})`,
      detail:
        'TikTok and Forge Quality work best with MP4 or MOV containers. Non-MP4 containers require full remuxing or re-encoding.',
      riskPoints: 24,
    });
  } else if (specs.alreadyPatched) {
    findings.push({
      id: 'container',
      category: 'container',
      status: 'pass',
      title: `Forge Quality patched ${specs.container} layout`,
      detail:
        'Container atoms are intentionally positioned by Forge Quality for TikTok upload protection. Upload directly to TikTok — do not re-remux or run faststart.',
      riskPoints: 0,
    });
  } else if (specs.faststart === false) {
    findings.push({
      id: 'container',
      category: 'container',
      status: 'warn',
      title: `${specs.container} missing faststart (moov atom at end)`,
      detail:
        'Metadata sits after the video payload, forcing players and upload pipelines to read the entire file before processing. Export with Fast Start / Web Optimized enabled when possible.',
      riskPoints: 10,
    });
  } else if (specs.faststart === true) {
    findings.push({
      id: 'container',
      category: 'container',
      status: 'pass',
      title: `${specs.container} container with faststart`,
      detail:
        'Metadata (`moov`) is placed before media data (`mdat`) for fast streaming and clean upload ingest.',
      riskPoints: 0,
    });
  } else {
    findings.push({
      id: 'container',
      category: 'container',
      status: 'info',
      title: `${specs.container} container detected`,
      detail: specs.fragmented
        ? 'Fragmented MP4 layout detected; standard progressive MP4 with faststart is preferred for uploads.'
        : 'Standard container detected, though faststart placement could not be confirmed.',
      riskPoints: specs.fragmented ? 12 : 0,
    });
  }

  // 8. Audio Track
  if (specs.audio) {
    const audioFourCC = specs.audio.codecFourCC?.trim().toLowerCase() ?? '';
    const rateKhz = specs.audio.sampleRate
      ? `${(specs.audio.sampleRate / 1000).toFixed(1).replace(/\.0$/, '')} kHz`
      : null;
    const chLabel =
      specs.audio.channels === 1
        ? 'Mono'
        : specs.audio.channels === 2
          ? 'Stereo'
          : specs.audio.channels
            ? `${specs.audio.channels} ch`
            : null;
    const metaSuffix = [rateKhz, chLabel].filter(Boolean).join(' · ');

    if (audioFourCC === 'mp4a') {
      findings.push({
        id: 'audio',
        category: 'audio',
        status: 'pass',
        title: `AAC audio${metaSuffix ? ` (${metaSuffix})` : ''}`,
        detail:
          'TikTok’s native audio format — avoids unnecessary audio transcoding.',
        riskPoints: 0,
      });
    } else {
      findings.push({
        id: 'audio',
        category: 'audio',
        status: 'warn',
        title: `Non-AAC audio (${specs.audio.codecLabel}${metaSuffix ? ` · ${metaSuffix}` : ''})`,
        detail:
          'TikTok expects AAC audio in MP4/MOV uploads. Other audio codecs (like PCM in MOV exports) trigger audio re-encoding.',
        riskPoints: 8,
      });
    }
  } else if (specs.parsedFromBoxes) {
    findings.push({
      id: 'audio',
      category: 'audio',
      status: 'info',
      title: 'No audio track detected',
      detail:
        'Silent video export. If you add sound inside the TikTok editor, TikTok may re-encode the video stream.',
      riskPoints: 0,
    });
  }

  const rawScore = findings.reduce((sum, item) => sum + item.riskPoints, 0);
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));

  const level: RiskLevel =
    score >= 60 ? 'high' : score >= 30 ? 'moderate' : 'low';
  const verdictLabel =
    level === 'high'
      ? 'High Risk'
      : level === 'moderate'
        ? 'Moderate Risk'
        : 'Low Risk';

  const statusOrder: Record<FindingStatus, number> = {
    fail: 0,
    warn: 1,
    info: 2,
    pass: 3,
  };
  const sortedFindings = [...findings].sort(
    (a, b) =>
      statusOrder[a.status] - statusOrder[b.status] ||
      b.riskPoints - a.riskPoints,
  );

  const counts = {
    pass: sortedFindings.filter((f) => f.status === 'pass').length,
    warn: sortedFindings.filter((f) => f.status === 'warn').length,
    fail: sortedFindings.filter((f) => f.status === 'fail').length,
    info: sortedFindings.filter((f) => f.status === 'info').length,
  };

  const issueTitles = sortedFindings
    .filter((f) => f.status === 'fail' || f.status === 'warn')
    .slice(0, 2)
    .map((f) => f.title.toLowerCase());

  let summary: string;
  let recommendationHeadline: string;
  let recommendationBody: string;

  if (specs.alreadyPatched) {
    summary =
      issueTitles.length > 0
        ? `Already patched by Forge Quality — ready for TikTok. Note: ${issueTitles.join(' and ')} still apply to the source stream, so do not re-patch this output.`
        : 'This file is already patched by Forge Quality and ready to upload directly to TikTok — no second pass needed.';
    recommendationHeadline = 'Already patched by Forge Quality — ready for TikTok';
    recommendationBody =
      'Upload this file directly to TikTok as-is. Do not run it through Forge Quality again or re-export it, as remuxing will strip the optimization.';
  } else if (level === 'high') {
    summary =
      issueTitles.length > 0
        ? `TikTok is very likely to re-encode this clip aggressively due to ${issueTitles.join(' and ')}.`
        : 'Multiple technical mismatches make this export a high-risk target for aggressive TikTok compression.';
    recommendationHeadline = 'Protect this export before uploading to TikTok';
    recommendationBody =
      'Run this clip through Forge Quality to prepare the container and reduce compression loss — enable optional re-encoding if your codec, frame rate, or file size needs normalization.';
  } else if (level === 'moderate') {
    summary =
      issueTitles.length > 0
        ? `A few flags (${issueTitles.join(', ')}) may push TikTok to compress this upload harder than necessary.`
        : 'Your file is mostly solid, with a few details that can trigger extra TikTok compression.';
    recommendationHeadline = 'Give this video a final pass with Forge Quality';
    recommendationBody =
      'Optimize your export with Forge Quality before posting so TikTok applies less compression and preserves the sharpness you exported — no forced re-encoding by default.';
  } else {
    summary =
      'Your technical specs look clean for TikTok. One final optimization pass helps preserve maximum detail on upload.';
    recommendationHeadline = 'Specs look sharp — lock it in for upload';
    recommendationBody =
      'Your video already has strong fundamentals. Run a fast Forge Quality optimization pass (zero forced re-encoding) so TikTok keeps more of your original bitrate and clarity.';
  }

  return {
    score,
    level,
    verdictLabel,
    summary,
    recommendationHeadline,
    recommendationBody,
    findings: sortedFindings,
    counts,
  };
}

export async function inspectVideoBlob(
  blob: Blob,
  options: {
    fileName?: string;
    mimeType?: string;
    videoElementMeta?: VideoElementMeta | null;
  } = {},
): Promise<VideoInspectionReport> {
  const fileName = options.fileName || 'video.mp4';
  const mimeType = options.mimeType || blob.type || '';
  const videoMeta = options.videoElementMeta ?? null;

  let parsed: ParsedBoxMetadata | null = null;
  try {
    parsed = await parseIsoBmffBlob(blob, fileName, mimeType);
  } catch {
    parsed = null;
  }

  const parsedFromBoxes = Boolean(
    parsed &&
    (parsed.encodedWidth ||
      parsed.videoCodecFourCC ||
      parsed.fps ||
      parsed.faststart !== null),
  );

  const rotation = parsed?.rotation ?? 0;
  let boxDisplayWidth = parsed?.encodedWidth ?? null;
  let boxDisplayHeight = parsed?.encodedHeight ?? null;
  if (
    boxDisplayWidth &&
    boxDisplayHeight &&
    (rotation === 90 || rotation === 270)
  ) {
    [boxDisplayWidth, boxDisplayHeight] = [boxDisplayHeight, boxDisplayWidth];
  }

  const hasValidElementDimensions =
    videoMeta !== null &&
    Number.isFinite(videoMeta.width) &&
    Number.isFinite(videoMeta.height) &&
    videoMeta.width > 0 &&
    videoMeta.height > 0;

  const alreadyPatched = parsed?.alreadyPatched ?? false;

  const preferBoxDimensions = Boolean(
    alreadyPatched &&
      boxDisplayWidth &&
      boxDisplayHeight &&
      (!hasValidElementDimensions ||
        Math.min(boxDisplayWidth, boxDisplayHeight) >
          Math.min(videoMeta.width, videoMeta.height)),
  );

  const width = preferBoxDimensions
    ? boxDisplayWidth
    : hasValidElementDimensions
      ? Math.round(videoMeta.width)
      : boxDisplayWidth;
  const height = preferBoxDimensions
    ? boxDisplayHeight
    : hasValidElementDimensions
      ? Math.round(videoMeta.height)
      : boxDisplayHeight;

  const hasValidElementDuration =
    videoMeta !== null &&
    Number.isFinite(videoMeta.duration) &&
    videoMeta.duration > 0;

  const durationSeconds =
    parsed?.durationSeconds ??
    (hasValidElementDuration ? videoMeta.duration : null);

  const container =
    parsed?.container && parsed.container !== 'Unknown'
      ? parsed.container
      : containerFromFilename(fileName, mimeType);

  const overallBitrateBps =
    durationSeconds && durationSeconds > 0 && blob.size > 0
      ? (blob.size * 8) / durationSeconds
      : null;

  const aspect = describeAspectRatio(width, height);
  const fps = parsed?.fps ?? null;

  const specs: VideoSpecs = {
    fileName,
    fileSizeBytes: blob.size,
    container,
    majorBrand: parsed?.majorBrand ?? null,
    faststart: parsed?.faststart ?? null,
    fragmented: parsed?.fragmented ?? false,
    alreadyPatched,
    width,
    height,
    encodedWidth: parsed?.encodedWidth ?? null,
    encodedHeight: parsed?.encodedHeight ?? null,
    rotation,
    aspectRatioLabel: aspect.label,
    aspectRatioValue: aspect.value,
    isVertical916: aspect.isVertical916,
    durationSeconds,
    fps,
    frameRateMode: parsed?.frameRateMode ?? 'Unknown',
    minFps: parsed?.minFps ?? null,
    maxFps: parsed?.maxFps ?? null,
    isStandardFps: isStandardFrameRate(fps),
    videoCodecFourCC: parsed?.videoCodecFourCC ?? null,
    videoCodecLabel: formatVideoCodec(parsed?.videoCodecFourCC ?? null),
    overallBitrateBps,
    videoBitrateBps: parsed?.videoBitrateBps ?? null,
    audio: parsed?.audio ?? null,
    parsedFromBoxes,
    verifiedWithVideoElement: Boolean(
      hasValidElementDimensions || hasValidElementDuration,
    ),
  };

  if (
    !specs.parsedFromBoxes &&
    !specs.verifiedWithVideoElement &&
    specs.container === 'Unknown'
  ) {
    throw new Error(
      'Could not read video metadata from this file. Please choose an MP4 or MOV video.',
    );
  }

  return {
    specs,
    risk: evaluateCompressionRisk(specs),
  };
}

export function readVideoElementMetadata(
  file: Blob,
  timeoutMs = 2500,
): Promise<VideoElementMeta | null> {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const video = document.createElement('video');
    const objectUrl = URL.createObjectURL(file);
    let settled = false;

    const finish = (result: VideoElementMeta | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
      resolve(result);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);

    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;

    video.onloadedmetadata = () => {
      finish({
        width: video.videoWidth,
        height: video.videoHeight,
        duration: video.duration,
      });
    };

    video.onerror = () => finish(null);
    video.src = objectUrl;
  });
}

export async function inspectVideoFile(
  file: File,
): Promise<VideoInspectionReport> {
  const videoElementMeta = await readVideoElementMetadata(file);
  return inspectVideoBlob(file, {
    fileName: file.name,
    mimeType: file.type,
    videoElementMeta,
  });
}
