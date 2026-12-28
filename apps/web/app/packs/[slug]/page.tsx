import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import {
  packBySlug,
  packageOptions,
  packPrice,
} from '../../../lib/packs/catalog';
import { Button } from '../../../components/ui/button';
import {
  DISCORD_INVITE_URL,
  DISCORD_TICKETS_URL,
  DiscordIcon,
} from '../../../components/discord-icon';
import styles from '../packs.module.css';

import {
  packPolicies as policies,
  packSupport,
} from '../../../lib/packs/policies';

function policyFor(slug: string) {
  return Object.hasOwn(policies, slug)
    ? policies[slug as keyof typeof policies]
    : undefined;
}

function formatBulletItem(item: string) {
  const colonIdx = item.indexOf(': ');
  if (colonIdx > 0 && colonIdx <= 42) {
    return (
      <>
        <strong className={styles.bulletLead}>{item.slice(0, colonIdx + 1)}</strong>{' '}
        {item.slice(colonIdx + 2)}
      </>
    );
  }
  return item;
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const policy = policyFor(slug);
  const pack = packBySlug(slug);
  if (policy)
    return { title: policy.title, robots: { index: false, follow: true } };
  if (!pack) return {};
  return {
    title: [pack.name, pack.packageLabel].filter(Boolean).join(' — '),
    description: pack.description,
    openGraph: {
      title: pack.name,
      description: pack.description,
      images: pack.images.map((image) => ({ url: image.src, alt: image.alt })),
    },
  };
}

export default async function PackDetail({ params }: Props) {
  const { slug } = await params;
  const policy = policyFor(slug);
  if (policy)
    return (
      <article className={styles.empty}>
        <Link href="/packs" className={styles.backButton}>
          <ArrowLeft size={18} aria-hidden="true" />
          Back to packs
        </Link>
        <h1>{policy.title}</h1>
        {policy.sections.map(([title, text]) => (
          <section key={title}>
            <h2>{title}</h2>
            <p>{text}</p>
          </section>
        ))}
        <p>
          <a href={`mailto:${packSupport}`}>{packSupport}</a>
        </p>
      </article>
    );
  const pack = packBySlug(slug);
  if (!pack) notFound();
  return (
    <>
      <Link href="/packs" className={styles.backButton}>
        <ArrowLeft size={18} aria-hidden="true" />
        Back to packs
      </Link>
      <header className={styles.heading}>
        <h1>{pack.name}</h1>
        <p>{pack.description}</p>
      </header>
      <div className={styles.detail}>
        <article className={`${styles.cardBody} ${styles.detailArticle}`}>
          {pack.images.map((image) => (
            <Image
              key={image.src}
              className={styles.preview}
              src={image.src}
              alt={image.alt}
              width={760}
              height={428}
            />
          ))}
          <div className={styles.detailIntro}>
            {pack.details.split('\n\n').map((paragraph) => (
              <p key={paragraph}>{paragraph}</p>
            ))}
          </div>
          <section className={styles.detailSection}>
            <h2>What’s included</h2>
            <ul className={styles.bulletList}>
              {pack.contents.map((item) => (
                <li key={item}>{formatBulletItem(item)}</li>
              ))}
            </ul>
          </section>
          {pack.quoteQuestions && (
            <section className={styles.detailSection}>
              <h2>What the Discord quote form asks</h2>
              <ul className={styles.bulletList}>
                {pack.quoteQuestions.map((question) => (
                  <li key={question}>{formatBulletItem(question)}</li>
                ))}
              </ul>
            </section>
          )}
          {pack.supportDetails && (
            <section className={styles.detailSection}>
              <h2>Premium: full 1-2-1 support</h2>
              <div className={styles.detailIntro}>
                {pack.supportDetails.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
              </div>
            </section>
          )}
          <p className={styles.detailMetaNote}>{pack.sizeLabel}</p>
          <section className={styles.detailSection}>
            <h2>Licence</h2>
            <p>{pack.licence}</p>
          </section>
        </article>
        <aside className={styles.card}>
          <div className={styles.cardBody}>
            {pack.family && (
              <nav className={styles.options} aria-label="Choose package">
                {packageOptions(pack).map((option) => (
                  <Link
                    key={option.id}
                    href={`/packs/${option.slug}`}
                    aria-current={option.id === pack.id ? 'page' : undefined}
                  >
                    <span>{option.packageLabel}</span>
                    <strong>{packPrice(option)}</strong>
                  </Link>
                ))}
              </nav>
            )}
            <h2>{packPrice(pack)}</h2>
            <p>
              {pack.pricingMode === 'quote'
                ? 'Bespoke quote — dependent on workload and time consumption. No subscription.'
                : 'One-time purchase. No subscription.'}
            </p>
            <p>
              Sold by Forged Quality.{' '}
              <a href={`mailto:${packSupport}`}>Contact support</a>
            </p>
            {pack.purchaseNotice && <p>{pack.purchaseNotice}</p>}
            <p>
              {pack.pricingMode === 'quote'
                ? 'To enquire about our Blender or editing work, join our Discord server and create a quote ticket. A project form will load asking specific questions about your project so we can give you an accurate quote.'
                : `To purchase ${[pack.name, pack.packageLabel].filter(Boolean).join(' — ')}, open a ticket in our Discord server and our team will get you set up.`}
            </p>
            <div className={styles.discordPurchase}>
              <Button
                asChild
                size="lg"
                className={`button-discord ${styles.discordButton}`}
              >
                <a
                  href={DISCORD_TICKETS_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <DiscordIcon size={18} />
                  {pack.pricingMode === 'quote'
                    ? 'Open a quote ticket on Discord'
                    : 'Open a ticket on Discord'}
                  <ArrowUpRight size={16} aria-hidden="true" />
                </a>
              </Button>
              <p className={styles.discordHelper}>
                Not in the server yet?{' '}
                <a
                  href={DISCORD_INVITE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Join our Discord
                </a>{' '}
                first, then open a ticket.
              </p>
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
