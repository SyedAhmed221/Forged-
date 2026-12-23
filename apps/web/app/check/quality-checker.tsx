'use client';

import Link from 'next/link';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Film,
  Gauge,
  Info,
  LoaderCircle,
  Lock,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  Volume2,
  XCircle,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import {
  formatBitrateMbps,
  formatBytes,
  formatDuration,
  formatFps,
  inspectVideoFile,
  type FindingStatus,
  type RiskLevel,
  type VideoInspectionReport,
} from '../../lib/video-inspect';
import styles from './check.module.css';

const GAUGE_RADIUS = 54;
const GAUGE_CIRCUMFERENCE = 2 * Math.PI * GAUGE_RADIUS;

function riskBadgeClass(level: RiskLevel): string {
  if (level === 'low') return styles.verdictLow;
  if (level === 'moderate') return styles.verdictModerate;
  return styles.verdictHigh;
}

function gaugeStrokeClass(level: RiskLevel): string {
  if (level === 'low') return styles.gaugeLow;
  if (level === 'moderate') return styles.gaugeModerate;
  return styles.gaugeHigh;
}

function findingCardClass(status: FindingStatus): string {
  switch (status) {
    case 'pass':
      return styles.findingPass;
    case 'warn':
      return styles.findingWarn;
    case 'fail':
      return styles.findingFail;
    default:
      return styles.findingInfo;
  }
}

function findingTagClass(status: FindingStatus): string {
  switch (status) {
    case 'pass':
      return styles.findingTagPass;
    case 'warn':
      return styles.findingTagWarn;
    case 'fail':
      return styles.findingTagFail;
    default:
      return '';
  }
}

function findingTagLabel(status: FindingStatus): string {
  switch (status) {
    case 'pass':
      return 'Pass';
    case 'warn':
      return 'Warning';
    case 'fail':
      return 'High risk';
    default:
      return 'Note';
  }
}

function specToneClass(status?: FindingStatus): string {
  if (status === 'pass') return styles.specTonePass;
  if (status === 'warn') return styles.specToneWarn;
  if (status === 'fail') return styles.specToneFail;
  return '';
}

function FindingIcon({ status }: { status: FindingStatus }) {
  if (status === 'pass') {
    return (
      <CheckCircle2 size={18} className={styles.findingIcon} aria-hidden />
    );
  }
  if (status === 'warn') {
    return (
      <AlertTriangle size={18} className={styles.findingIcon} aria-hidden />
    );
  }
  if (status === 'fail') {
    return <XCircle size={18} className={styles.findingIcon} aria-hidden />;
  }
  return <Info size={18} className={styles.findingIcon} aria-hidden />;
}

export function QualityChecker() {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const runIdRef = useRef(0);

  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [report, setReport] = useState<VideoInspectionReport | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  async function handleFile(file: File | undefined | null) {
    if (!file) return;
    const runId = ++runIdRef.current;

    setLoading(true);
    setError('');
    setPreviewFailed(false);

    const nextUrl = URL.createObjectURL(file);
    setPreviewUrl((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return nextUrl;
    });

    try {
      const nextReport = await inspectVideoFile(file);
      if (runId !== runIdRef.current) return;
      setReport(nextReport);
    } catch (cause) {
      if (runId !== runIdRef.current) return;
      setReport(null);
      setPreviewUrl((previous) => {
        if (previous) URL.revokeObjectURL(previous);
        return null;
      });
      setError(
        cause instanceof Error
          ? cause.message
          : 'Could not inspect this video file. Please choose an MP4 or MOV export.',
      );
    } finally {
      if (runId === runIdRef.current) {
        setLoading(false);
      }
    }
  }

  function onInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    void handleFile(file);
  }

  function onDragOver(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    if (!dragging) setDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    setDragging(false);
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    void handleFile(file);
  }

  function openPicker() {
    inputRef.current?.click();
  }

  function onDropzoneKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openPicker();
    }
  }

  function reset() {
    runIdRef.current += 1;
    setReport(null);
    setError('');
    setPreviewFailed(false);
    setPreviewUrl((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return null;
    });
  }

  const findingByCategory = (category: string) =>
    report?.risk.findings.find((item) => item.category === category)?.status;

  const gaugeOffset = report
    ? GAUGE_CIRCUMFERENCE * (1 - Math.max(4, report.risk.score) / 100)
    : GAUGE_CIRCUMFERENCE;

  return (
    <div
      className={styles.shell}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <section
        className="panel"
        aria-label="Browser pre-upload quality checker"
      >
        <div className={styles.panelBody}>
          <div className={styles.privacyBar}>
            <span className={styles.privacyCopy}>
              <Lock size={16} aria-hidden />
              <span>
                Runs 100% in your browser — your video never leaves your device.
              </span>
            </span>
            <div className={styles.privacyTags}>
              <span className={styles.privacyTag}>NO LOGIN</span>
              <span className={styles.privacyTag}>ZERO UPLOAD</span>
              <span className={styles.privacyTag}>MP4 · MOV</span>
            </div>
          </div>

          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept="video/mp4,video/quicktime,.mp4,.mov,.m4v,video/*"
            className={styles.fileInput}
            onChange={onInputChange}
          />

          {!report && !loading && (
            <div
              role="button"
              tabIndex={0}
              aria-label="Choose or drop a video file to inspect"
              className={`${styles.dropzone} ${dragging ? styles.dropzoneDragging : ''}`}
              onClick={openPicker}
              onKeyDown={onDropzoneKeyDown}
            >
              <div className={styles.dropOrbit} aria-hidden>
                <div className={styles.dropOrbitInner}>
                  <Upload size={24} />
                </div>
              </div>
              <h2>Drop your video to check TikTok compression risk</h2>
              <p>
                Drag an MP4 or MOV here, or{' '}
                <span className={styles.dropBrowse}>browse your device</span>
              </p>
              <span className={styles.dropMeta}>
                Reads container atoms directly via File.slice · Instant even on
                large 4K exports
              </span>
            </div>
          )}

          {loading && (
            <div className={styles.loadingBox} role="status" aria-live="polite">
              <LoaderCircle size={20} className="spin" aria-hidden />
              <span>Inspecting MP4/MOV atoms and frame timing locally…</span>
            </div>
          )}

          {error && (
            <div className={styles.errorBanner} role="alert">
              <AlertTriangle size={18} aria-hidden />
              <span>{error}</span>
            </div>
          )}

          <div role="status" aria-atomic="true" className="sr-only">
            {loading
              ? 'Inspecting video metadata locally.'
              : report
                ? `Inspection complete. Compression risk is ${report.risk.verdictLabel} with a score of ${report.risk.score} out of 100.`
                : ''}
          </div>

          {report && !loading && (
            <article
              className={styles.report}
              aria-label="Video quality report"
            >
              {report.specs.alreadyPatched && (
                <div className={styles.patchedBanner} role="status">
                  <div className={styles.patchedBannerMain}>
                    <ShieldCheck
                      size={20}
                      className={styles.patchedBannerIcon}
                      aria-hidden
                    />
                    <div className={styles.patchedBannerCopy}>
                      <strong>
                        Already patched by Forge Quality — ready for TikTok
                      </strong>
                      <p>
                        This file already has Forge Quality’s upload protection
                        applied. Upload it directly to TikTok as-is — do not
                        patch it a second time or re-export with faststart,
                        which would strip the optimization.
                      </p>
                    </div>
                  </div>
                  <span className={styles.patchedBadge}>Patched</span>
                </div>
              )}

              <div className={styles.reportTop}>
                <div className={styles.previewCard}>
                  <div className={styles.previewStage}>
                    {previewUrl && !previewFailed ? (
                      <video
                        key={previewUrl}
                        src={previewUrl}
                        controls
                        playsInline
                        muted
                        preload="metadata"
                        className={styles.previewVideo}
                        onError={() => setPreviewFailed(true)}
                      />
                    ) : (
                      <div className={styles.previewFallback}>
                        <Film size={28} aria-hidden />
                        <p>
                          Browser preview unavailable for this codec, but
                          container specs were parsed directly from your file.
                        </p>
                      </div>
                    )}
                  </div>
                  <div className={styles.previewFooter}>
                    <div className={styles.fileTitleRow}>
                      <Film size={16} aria-hidden />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          className={styles.fileName}
                          title={report.specs.fileName}
                        >
                          {report.specs.fileName}
                        </div>
                        <div className={styles.fileSub}>
                          {formatBytes(report.specs.fileSizeBytes)}
                          {report.specs.durationSeconds !== null
                            ? ` · ${formatDuration(report.specs.durationSeconds)}`
                            : ''}
                          {report.specs.container !== 'Unknown'
                            ? ` · ${report.specs.container}`
                            : ''}
                        </div>
                      </div>
                    </div>
                    <div className={styles.previewActions}>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={openPicker}
                      >
                        <RefreshCw size={14} aria-hidden />
                        Check another video
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={reset}
                      >
                        Clear
                      </Button>
                    </div>
                  </div>
                </div>

                <div className={styles.riskCard}>
                  <div className={styles.riskHeader}>
                    <div className={styles.riskCopy}>
                      <span className={styles.riskEyebrow}>
                        TikTok Compression Risk
                      </span>
                      <div className={styles.verdictRow}>
                        <span
                          className={`${styles.verdictBadge} ${riskBadgeClass(report.risk.level)}`}
                        >
                          <Gauge size={14} aria-hidden />
                          {report.risk.verdictLabel}
                        </span>
                      </div>
                      <p className={styles.riskSummary}>
                        {report.risk.summary}
                      </p>
                    </div>

                    <div
                      className={styles.gaugeWrap}
                      aria-label={`Compression risk score ${report.risk.score} out of 100`}
                    >
                      <svg
                        viewBox="0 0 132 132"
                        className={styles.gaugeSvg}
                        aria-hidden
                      >
                        <circle
                          cx="66"
                          cy="66"
                          r={GAUGE_RADIUS}
                          className={styles.gaugeTrack}
                        />
                        <circle
                          cx="66"
                          cy="66"
                          r={GAUGE_RADIUS}
                          strokeDasharray={GAUGE_CIRCUMFERENCE}
                          strokeDashoffset={gaugeOffset}
                          className={`${styles.gaugeFill} ${gaugeStrokeClass(report.risk.level)}`}
                        />
                      </svg>
                      <div className={styles.gaugeCenter}>
                        <span className={styles.gaugeScore}>
                          {report.risk.score}
                        </span>
                        <span className={styles.gaugeLabel}>RISK / 100</span>
                      </div>
                    </div>
                  </div>

                  <div className={styles.scaleBlock}>
                    <div className={styles.scaleTrack} aria-hidden>
                      <span
                        className={styles.scaleThumb}
                        style={{
                          left: `${Math.min(98, Math.max(2, report.risk.score))}%`,
                        }}
                      />
                    </div>
                    <div className={styles.scaleLabels}>
                      <span>0 · Low risk</span>
                      <span>30 · Moderate</span>
                      <span>60+ · High risk</span>
                    </div>
                  </div>

                  <div className={styles.riskCounters}>
                    <span
                      className={`${styles.counterPill} ${styles.counterPass}`}
                    >
                      <CheckCircle2 size={14} aria-hidden />
                      {report.risk.counts.pass} passed
                    </span>
                    <span
                      className={`${styles.counterPill} ${styles.counterWarn}`}
                    >
                      <AlertTriangle size={14} aria-hidden />
                      {report.risk.counts.warn} warnings
                    </span>
                    <span
                      className={`${styles.counterPill} ${styles.counterFail}`}
                    >
                      <XCircle size={14} aria-hidden />
                      {report.risk.counts.fail} high risk
                    </span>
                  </div>
                </div>
              </div>

              <section
                className={styles.sectionBlock}
                aria-label="Technical specs"
              >
                <div className={styles.sectionHeader}>
                  <h3>Technical Specifications</h3>
                  <span className={styles.sectionHint}>
                    {report.specs.parsedFromBoxes
                      ? 'Parsed directly from MP4/MOV atoms'
                      : 'Read via browser media decoder'}
                    {report.specs.verifiedWithVideoElement
                      ? ' · verified with local preview'
                      : ''}
                  </span>
                </div>
                <dl className={styles.specsGrid}>
                  <div
                    className={`${styles.specCard} ${specToneClass(
                      findingByCategory('aspect-ratio') === 'fail'
                        ? 'fail'
                        : findingByCategory('resolution'),
                    )}`}
                  >
                    <dt>Resolution &amp; Aspect</dt>
                    <dd>
                      {report.specs.width && report.specs.height
                        ? `${report.specs.width} × ${report.specs.height}`
                        : 'Unavailable'}
                    </dd>
                    <span className={styles.specSub}>
                      {report.specs.aspectRatioLabel
                        ? `${report.specs.aspectRatioLabel} ${report.specs.isVertical916 ? '· Native TikTok vertical' : '· Non-9:16'}`
                        : 'Aspect ratio unknown'}
                      {report.specs.rotation !== 0
                        ? ` (${report.specs.rotation}° rotated)`
                        : ''}
                      {report.specs.alreadyPatched &&
                      report.specs.width &&
                      report.specs.height &&
                      Math.min(report.specs.width, report.specs.height) < 1070
                        ? ' · Patched header metadata'
                        : ''}
                    </span>
                  </div>

                  <div
                    className={`${styles.specCard} ${specToneClass(findingByCategory('framerate'))}`}
                  >
                    <dt>Frame Rate &amp; Mode</dt>
                    <dd>
                      {report.specs.fps
                        ? `${formatFps(report.specs.fps)} fps`
                        : 'Unavailable'}
                    </dd>
                    <span className={styles.specSub}>
                      {report.specs.frameRateMode === 'VFR'
                        ? report.specs.minFps &&
                          report.specs.maxFps &&
                          Math.abs(report.specs.maxFps - report.specs.minFps) >=
                            1
                          ? `VFR (${formatFps(report.specs.minFps)}–${formatFps(report.specs.maxFps)} fps)`
                          : 'VFR (Variable Frame Rate)'
                        : report.specs.frameRateMode === 'CFR'
                          ? 'CFR (Constant Frame Rate)'
                          : 'Timing table unavailable'}
                    </span>
                  </div>

                  <div
                    className={`${styles.specCard} ${specToneClass(findingByCategory('codec'))}`}
                  >
                    <dt>Video Codec</dt>
                    <dd>{report.specs.videoCodecLabel}</dd>
                    <span className={styles.specSub}>
                      {report.specs.videoCodecFourCC
                        ? `FourCC: ${report.specs.videoCodecFourCC}`
                        : 'Codec FourCC not exposed'}
                    </span>
                  </div>

                  <div
                    className={`${styles.specCard} ${specToneClass(findingByCategory('bitrate'))}`}
                  >
                    <dt>Bitrate</dt>
                    <dd>
                      {report.specs.overallBitrateBps
                        ? formatBitrateMbps(report.specs.overallBitrateBps)
                        : 'Unavailable'}
                    </dd>
                    <span className={styles.specSub}>
                      {report.specs.videoBitrateBps
                        ? `Video track ~${formatBitrateMbps(report.specs.videoBitrateBps)}`
                        : 'Overall file average'}
                    </span>
                  </div>

                  <div
                    className={`${styles.specCard} ${specToneClass(findingByCategory('audio'))}`}
                  >
                    <dt>Audio Track</dt>
                    <dd>
                      {report.specs.audio
                        ? report.specs.audio.codecLabel
                        : 'No audio track'}
                    </dd>
                    <span className={styles.specSub}>
                      {report.specs.audio
                        ? [
                            report.specs.audio.sampleRate
                              ? `${(report.specs.audio.sampleRate / 1000).toFixed(1).replace(/\.0$/, '')} kHz`
                              : null,
                            report.specs.audio.channels === 1
                              ? 'Mono'
                              : report.specs.audio.channels === 2
                                ? 'Stereo'
                                : report.specs.audio.channels
                                  ? `${report.specs.audio.channels} ch`
                                  : null,
                            report.specs.audio.codecFourCC
                              ? report.specs.audio.codecFourCC
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ') || 'Audio track present'
                        : 'Silent video export'}
                    </span>
                  </div>

                  <div
                    className={`${styles.specCard} ${specToneClass(
                      findingByCategory('filesize') === 'fail'
                        ? 'fail'
                        : findingByCategory('container'),
                    )}`}
                  >
                    <dt>File &amp; Container</dt>
                    <dd>
                      {formatBytes(report.specs.fileSizeBytes)} ·{' '}
                      {report.specs.container}
                    </dd>
                    <span className={styles.specSub}>
                      {report.specs.alreadyPatched
                        ? 'Forge Quality patched layout'
                        : report.specs.faststart === true
                          ? 'Faststart ready (moov before mdat)'
                          : report.specs.faststart === false
                            ? 'Missing faststart (moov at end)'
                            : report.specs.fragmented
                              ? 'Fragmented layout (mvex)'
                              : 'Atom order unverified'}
                    </span>
                  </div>
                </dl>
              </section>

              <section
                className={styles.sectionBlock}
                aria-label="Findings checklist"
              >
                <div className={styles.sectionHeader}>
                  <h3>Findings Checklist</h3>
                  <span className={styles.sectionHint}>
                    Ordered by compression impact
                  </span>
                </div>
                <ul className={styles.findingsList}>
                  {report.risk.findings.map((item) => (
                    <li
                      key={item.id}
                      className={`${styles.findingItem} ${findingCardClass(item.status)}`}
                    >
                      <FindingIcon status={item.status} />
                      <div className={styles.findingBody}>
                        <span className={styles.findingTitle}>
                          {item.title}
                        </span>
                        <p className={styles.findingDetail}>{item.detail}</p>
                      </div>
                      <span
                        className={`${styles.findingTag} ${findingTagClass(item.status)}`}
                      >
                        {findingTagLabel(item.status)}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>

              <section
                className={styles.ctaBanner}
                aria-label="Optimize with Forge Quality"
              >
                <div className={styles.ctaCopy}>
                  <h3>{report.risk.recommendationHeadline}</h3>
                  <p>{report.risk.recommendationBody}</p>
                </div>
                <div className={styles.ctaActions}>
                  {report.specs.alreadyPatched ? (
                    <>
                      <Button asChild size="lg">
                        <Link href="/analytics">
                          Check Post in TikTok Analytics
                          <ArrowUpRight size={17} aria-hidden />
                        </Link>
                      </Button>
                      <Button asChild variant="secondary" size="lg">
                        <Link href="/optimize">Patch Another Video</Link>
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button asChild size="lg">
                        <Link href="/optimize">
                          Optimize with Forge Quality
                          <ArrowUpRight size={17} aria-hidden />
                        </Link>
                      </Button>
                      <Button asChild variant="secondary" size="lg">
                        <Link href="/packs">Explore Quality Packs</Link>
                      </Button>
                      <Link href="/subscription" className="text-link">
                        Compare plans <ArrowRight size={14} aria-hidden />
                      </Link>
                    </>
                  )}
                </div>
              </section>
            </article>
          )}

          {!report && !loading && (
            <div
              className={styles.featureGrid}
              aria-label="What this tool checks"
            >
              <div className={styles.featureItem}>
                <strong>
                  <SlidersHorizontal size={15} aria-hidden />
                  Resolution &amp; 9:16 Check
                </strong>
                <p>
                  Detects rotation metadata, 1080p vs 4K scaling risk, and
                  non-9:16 cropping before upload.
                </p>
              </div>
              <div className={styles.featureItem}>
                <strong>
                  <Gauge size={15} aria-hidden />
                  CFR vs VFR Frame Timing
                </strong>
                <p>
                  Parses sample timing tables (<code>stts</code>) to catch
                  variable frame rate exports that cause stutter.
                </p>
              </div>
              <div className={styles.featureItem}>
                <strong>
                  <Volume2 size={15} aria-hidden />
                  Codec, Audio &amp; Faststart
                </strong>
                <p>
                  Verifies H.264/HEVC, AAC audio, bitrate balance, and whether{' '}
                  <code>moov</code> is placed for faststart.
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      {!report && (
        <section className={styles.ctaBanner} aria-label="Ready to optimize">
          <div className={styles.ctaCopy}>
            <h3>Want TikTok to keep more of your export sharpness?</h3>
            <p>
              After checking your file here, run it through Forge Quality to
              prepare your MP4 or MOV without forced re-encoding — no TikTok
              login required.
            </p>
          </div>
          <div className={styles.ctaActions}>
            <Button asChild>
              <Link href="/optimize">
                Optimize with Forge Quality
                <ArrowUpRight size={16} aria-hidden />
              </Link>
            </Button>
            <Button asChild variant="secondary">
              <Link href="/subscription">
                <ShieldCheck size={15} aria-hidden />
                Compare plans
              </Link>
            </Button>
          </div>
        </section>
      )}
    </div>
  );
}
