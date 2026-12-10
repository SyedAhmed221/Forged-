import type { Metadata } from 'next';
import { Barlow, JetBrains_Mono, Michroma } from 'next/font/google';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import './globals.css';
import { Shell } from '../components/shell';
import {
  firstMonthCoupon,
  firstMonthOfferEndsAt,
} from '../lib/subscription-offer';

const barlow = Barlow({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  variable: '--font-barlow',
});

const michroma = Michroma({
  subsets: ['latin'],
  weight: '400',
  display: 'swap',
  variable: '--font-michroma',
});

const jetBrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-jetbrains-mono',
});

export const metadata: Metadata = {
  title: {
    default: 'Forge Quality — Your video, ready for what’s next.',
    template: '%s · Forge Quality',
  },
  description:
    'A private workspace for TikTok upload optimization. Upload, optimize, and download your next video.',
  openGraph: {
    title: 'Forge Quality — Your video, ready for what’s next.',
    description:
      'A private workspace for TikTok upload optimization. Upload, optimize, and download your next video.',
    images: [
      {
        url: '/branding/fq-banner.jpg',
        width: 1600,
        height: 640,
        alt: 'Forge Quality',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Forge Quality — Your video, ready for what’s next.',
    description:
      'A private workspace for TikTok upload optimization. Upload, optimize, and download your next video.',
    images: ['/branding/fq-banner.jpg'],
  },
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const offerEnabled = Boolean(firstMonthCoupon());
  const offerEndsAt = offerEnabled ? firstMonthOfferEndsAt() : null;
  return (
    <html
      lang="en"
      className={`${barlow.variable} ${michroma.variable} ${jetBrainsMono.variable}`}
    >
      <body>
        <Shell
          firstMonthOfferEnabled={offerEnabled}
          firstMonthOfferEndsAt={offerEndsAt}
        >
          {children}
        </Shell>
        <Analytics />
        <SpeedInsights />
      </body>
    </html>
  );
}
