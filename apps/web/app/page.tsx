import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowUpRight,
  Upload,
  SlidersHorizontal,
  Download,
  Zap,
  Lock,
  ShieldCheck,
  ScanSearch,
} from 'lucide-react';
import { HeroComparison } from '../components/hero-comparison';
import { CreatorShowcase } from '../components/creator-showcase';
import { DISCORD_INVITE_URL, DiscordIcon } from '../components/discord-icon';
import { Button } from '../components/ui/button';

export default function Home() {
  return (
    <div className="page landing">
      <section className="hero-stage">
        <div className="hero-backdrop" aria-hidden="true">
          <Image
            src="/branding/fq-banner.webp"
            alt=""
            width={1600}
            height={640}
            sizes="100vw"
            priority
          />
          <div className="hero-backdrop-grid" />
          <div className="hero-backdrop-scrim" />
        </div>
        <div className="hero-centered">
          <div className="hero-badge">
            <span className="hero-badge-dot" aria-hidden="true" />
            4K · 120 FPS · ZERO FORCED RE-ENCODING
          </div>
          <h1>You made it. Now make it upload-ready.</h1>
          <p>
            Optimize your MP4 or MOV exports for TikTok without losing
            sharpness. Private storage, no TikTok login needed.
          </p>
          <div className="hero-cta">
            <Button asChild size="lg" className="hero-cta-primary">
              <Link href="/optimize">
                Optimize a video <ArrowUpRight size={18} />
              </Link>
            </Button>
            <Button
              asChild
              size="lg"
              variant="secondary"
              className="hero-cta-secondary"
            >
              <Link href="/packs">Explore Quality Packs</Link>
            </Button>
          </div>
          <ul className="hero-specs" aria-label="Key capabilities">
            <li>
              <Zap size={14} aria-hidden="true" />
              Instant Forge Engine
            </li>
            <li>
              <Lock size={14} aria-hidden="true" />
              No TikTok login
            </li>
            <li>
              <ShieldCheck size={14} aria-hidden="true" />
              Private 24h cleanup
            </li>
          </ul>
        </div>
        <div className="hero-media">
          <div className="hero-media-frame">
            <HeroComparison />
          </div>
        </div>
      </section>
      <CreatorShowcase />
      <section className="workflow-section" id="workflow">
        <div className="workflow-heading">
          <h2>Three steps. Then it’s yours.</h2>
          <p>
            No account linking, no forced re-encoding, and automatic 24-hour
            cleanup.
          </p>
        </div>
        <ol className="workflow-steps">
          {[
            {
              icon: Upload,
              title: 'Drop your video',
              copy: 'Start with your finished MP4 or MOV. Preview it before it leaves your device.',
            },
            {
              icon: SlidersHorizontal,
              title: 'Give it a final pass',
              copy: 'Optimize your export for TikTok, with optional preprocessing only when you need it.',
            },
            {
              icon: Download,
              title: 'Take it from here',
              copy: 'Download your optimized video and upload it to TikTok when you’re ready.',
            },
          ].map((step, index) => (
            <li key={step.title} className="workflow-step">
              <div className="workflow-step-head">
                <span className="workflow-step-num">0{index + 1}</span>
                <step.icon size={18} aria-hidden="true" />
              </div>
              <h3>{step.title}</h3>
              <p>{step.copy}</p>
            </li>
          ))}
        </ol>
      </section>
      <section
        className="checker-cta"
        aria-label="Free browser pre-upload quality checker"
      >
        <div className="checker-cta-copy">
          <span className="checker-cta-kicker">
            <ScanSearch size={13} aria-hidden="true" />
            FREE BROWSER TOOL · NO LOGIN
          </span>
          <h2>Check your export before you upload.</h2>
          <p>
            Inspect resolution, VFR, codec, bitrate, audio, and faststart in
            milliseconds. Runs 100% in your browser — your video never leaves
            your device.
          </p>
        </div>
        <div className="checker-cta-actions">
          <Button asChild size="lg" variant="secondary">
            <Link href="/check">
              Run free quality check
              <ArrowUpRight size={17} />
            </Link>
          </Button>
        </div>
      </section>
      <section
        className="community-cta"
        aria-label="Join the Forge Quality Discord"
      >
        <div className="community-cta-copy">
          <h2>Join the Forge Quality Discord.</h2>
          <p>
            Get export tips, creator results, pack support, and early updates
            straight from the community.
          </p>
        </div>
        <div className="community-cta-actions">
          <Button asChild size="lg" className="button-discord">
            <a
              href={DISCORD_INVITE_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              <DiscordIcon size={19} />
              Join Discord
              <ArrowUpRight size={17} />
            </a>
          </Button>
        </div>
      </section>
      <p className="fineprint">
        Optimization prepares your file for upload. Platform processing and
        final playback quality may vary.
      </p>
    </div>
  );
}
