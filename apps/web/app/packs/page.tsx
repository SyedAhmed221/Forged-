import Image from 'next/image';
import Link from 'next/link';
import {
  storefrontPacks,
  packageOptions,
  packPrice,
} from '../../lib/packs/catalog';
import { Button } from '../../components/ui/button';
import styles from './packs.module.css';

export default function PacksPage() {
  const packs = storefrontPacks();
  return (
    <>
      <div className={styles.banner}>
        <Image
          src="/branding/packs-banner.webp"
          alt="Forge Quality chrome emblem banner"
          width={1600}
          height={440}
          sizes="(max-width: 1120px) 100vw, 1040px"
          priority
        />
      </div>
      <header className={styles.heading}>
        <h1>Forge Packs</h1>
        <p>
          Packs and bespoke Blender &amp; editing services. Open a ticket in our
          Discord server to purchase a pack or request a custom quote.
        </p>
      </header>
      {packs.length ? (
        <div className={styles.grid}>
          {packs.map((pack) => (
            <article key={pack.id} className={styles.card}>
              {pack.images[0] && (
                <Image
                  className={styles.preview}
                  src={pack.images[0].src}
                  alt={pack.images[0].alt}
                  width={640}
                  height={360}
                />
              )}
              <div className={styles.cardBody}>
                <h2>{pack.name}</h2>
                <p>{pack.description}</p>
                <div className={styles.cardFooter}>
                  <div className={styles.cardPrices}>
                    {packageOptions(pack).map((option) => (
                      <p key={option.id}>
                        {option.packageLabel && (
                          <span>{option.packageLabel} · </span>
                        )}
                        <strong>{packPrice(option)}</strong>
                      </p>
                    ))}
                    {pack.pricingMode === 'quote' && (
                      <p className={styles.quoteNote}>
                        Dependent on workload &amp; time consumption
                      </p>
                    )}
                  </div>
                  <Button asChild className={styles.cardAction}>
                    <Link
                      href={`/packs/${pack.slug}`}
                      aria-label={`${pack.ctaLabel ?? 'View pack'} — ${pack.name}`}
                    >
                      {pack.ctaLabel ?? 'View pack'}
                    </Link>
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className={styles.empty}>
          <h2>Packs are coming soon</h2>
          <p>Check back when the first packs are available.</p>
        </div>
      )}
    </>
  );
}
