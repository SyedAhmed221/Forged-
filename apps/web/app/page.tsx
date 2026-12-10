import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowUpRight,
  Upload,
  SlidersHorizontal,
  Download,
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
            <h2 id="premium-offer-heading">
              Your first month of Premium is half price
            </h2>
            <p>
              Limited launch offer: unlock 4K, 120 FPS, 400 MB uploads, and
              unlimited passes for{' '}
              <strong>£{(firstMonthPrice / 100).toFixed(2)}</strong>{' '}
              <span className="premium-strike">
                £{premiumPlans.monthly.amount / 100}
              </span>{' '}
              your first month, then £{premiumPlans.monthly.amount / 100}/month.
              First-time Premium subscribers, cancel anytime.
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
      <section className="hero-stage">
        <div className="hero-banner">
          <Image
            src="/branding/fq-banner.webp"
            alt="Forge Quality chrome emblem"
            width={1600}
            height={640}
            sizes="(max-width: 960px) 100vw, 960px"
            priority
          />
        </div>
        <div className="hero-centered">
          <h1>You made it. Now make it upload-ready.</h1>
          <p>
            Optimize your MP4 or MOV exports for TikTok without losing
            sharpness. Private storage, no TikTok login needed.
          </p>
          <div className="hero-cta">
            <Button asChild size="lg">
              <Link href="/optimize">
                Optimize a video <ArrowUpRight size={18} />
              </Link>
            </Button>
          </div>
        </div>
        <div className="hero-media">
          <HeroComparison />
        </div>
      </section>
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
                <span className="workflow-step-num">{index + 1}</span>
                <step.icon size={18} aria-hidden="true" />
              </div>
              <h3>{step.title}</h3>
              <p>{step.copy}</p>
            </li>
          ))}
        </ol>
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
