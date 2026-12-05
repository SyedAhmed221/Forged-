import Link from 'next/link';
import {
  ArrowUpRight,
  ArrowRight,
  Upload,
  SlidersHorizontal,
  Download,
  ShieldCheck,
} from 'lucide-react';
import { HeroComparison } from '../components/hero-comparison';
import { DISCORD_INVITE_URL, DiscordIcon } from '../components/discord-icon';
import { OfferCountdown } from '../components/offer-countdown';
import { Button } from '../components/ui/button';
import {
  firstMonthPercentOff,
  firstMonthPrice,
  premiumPlans,
} from '../../../packages/shared/src/plans';
import {
  firstMonthCoupon,
  firstMonthOfferEndsAt,
} from '../lib/subscription-offer';

export default function Home() {
  const offerActive = Boolean(firstMonthCoupon());
  const offerEndsAt = offerActive ? firstMonthOfferEndsAt() : null;
  return (
    <div className="page landing">
      {offerActive && (
        <section
          className="premium-announcement"
          aria-labelledby="premium-offer-heading"
        >
          <div className="premium-announcement-copy">
            <span className="premium-announcement-kicker">
              <span className="offer-live-dot" aria-hidden="true" />
              LIMITED-TIME SALE · {firstMonthPercentOff}% OFF FIRST MONTH
            </span>
            <h2 id="premium-offer-heading">
              Your first month of Premium is half price
            </h2>
            <p>
              Unlock 4K, 120 FPS, 400 MB uploads and unlimited passes for{' '}
              <strong>£{(firstMonthPrice / 100).toFixed(2)}</strong>{' '}
              <span className="premium-strike">
                £{premiumPlans.monthly.amount / 100}
              </span>{' '}
              your first month, then £{premiumPlans.monthly.amount / 100}/month.
              Limited launch offer for first-time Premium subscribers — cancel
              anytime.
            </p>
          </div>
          <div className="premium-announcement-aside">
            {offerEndsAt && <OfferCountdown endsAt={offerEndsAt} />}
            <Link
              href="/subscription#monthly-plan"
              className="premium-announcement-link"
            >
              Claim {firstMonthPercentOff}% off{' '}
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}
      <div className="eyebrow">
        <span className="tiny-line" />
        THE FINAL STEP IN YOUR WORKFLOW
      </div>
      <section className="hero">
        <div className="hero-copy">
          <span className="tag">
            <span /> BUILT FOR CREATORS
          </span>
          <h1>
            You made it.
            <br />
            Now make it
            <br />
            <span>upload-ready.</span>
          </h1>
          <p>
            Your next great video deserves a strong finish. Optimize your
            exports for TikTok, without complicating your creative process.
          </p>
          <div className="hero-actions">
            <Button asChild size="lg">
              <Link href="/optimize">
                Optimize a video <ArrowUpRight size={19} />
              </Link>
            </Button>
            <span className="hero-note">
              MP4 & MOV
              <br />
              <strong>Your original stays yours.</strong>
            </span>
          </div>
          <div className="trust-row">
            <ShieldCheck size={15} /> Private storage <span>•</span> No TikTok
            login needed
          </div>
        </div>
        <HeroComparison />
      </section>
      <div className="feature-strip">
        <div>
          <span>01</span>
          <strong>One simple workflow</strong>
          <p>From your export to your next upload.</p>
        </div>
        <div>
          <span>02</span>
          <strong>Extra prep, only if needed</strong>
          <p>Optional encoding. You’re in control.</p>
        </div>
        <div>
          <span>03</span>
          <strong>Private from start to finish</strong>
          <p>Short-lived links. Automatic cleanup.</p>
        </div>
      </div>
      <section className="how-section" id="workflow">
        <div>
          <div className="eyebrow">LESS FRICTION. MORE CREATING.</div>
          <h2>Three steps. Then it’s yours.</h2>
        </div>
        <Link href="/optimize" className="text-link">
          Let’s get started <ArrowRight size={16} />
        </Link>
      </section>
      <div className="step-grid">
        {[
          {
            icon: Upload,
            title: 'Drop your video',
            copy: 'Start with your finished MP4 or MOV. Preview it before it leaves your device.',
          },
          {
            icon: SlidersHorizontal,
            title: 'Give it a final pass',
            copy: 'Optimize your video, with optional preprocessing for an uncompressed export.',
          },
          {
            icon: Download,
            title: 'Take it from here',
            copy: 'Download your optimized video and upload it to TikTok when you’re ready.',
          },
        ].map((s, i) => (
          <article key={s.title} className="step-card">
            <div className="step-card-top">
              <s.icon size={21} />
              <span>0{i + 1}</span>
            </div>
            <h3>{s.title}</h3>
            <p>{s.copy}</p>
          </article>
        ))}
      </div>
      <section
        className="community-cta"
        aria-label="Join the Forge Quality Discord"
      >
        <div className="community-cta-copy">
          <div className="eyebrow">
            <span className="tiny-line" />
            COMMUNITY
          </div>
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
