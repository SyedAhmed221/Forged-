import type { Metadata } from 'next';
import { ShieldCheck } from 'lucide-react';
import { QualityChecker } from './quality-checker';

export const metadata: Metadata = {
  title: 'Pre-Upload Quality Checker',
  description:
    'Free browser-based TikTok pre-upload quality checker. Inspect MP4/MOV resolution, 9:16 aspect ratio, VFR vs CFR frame rate, codec, bitrate, audio, and faststart without uploading your video.',
  openGraph: {
    title: 'Free Pre-Upload Quality Checker · Forge Quality',
    description:
      'Inspect your MP4 or MOV export for TikTok compression risk 100% locally in your browser — no login, no upload.',
  },
};

export default function CheckPage() {
  return (
    <div className="page">
      <header className="page-heading">
        <div>
          <div className="eyebrow">
            <span className="tiny-line" />
            FREE BROWSER TOOL · NO LOGIN REQUIRED
          </div>
          <h1>Pre-Upload Quality Checker</h1>
          <p>
            Inspect your MP4 or MOV export for TikTok compression triggers —
            resolution, VFR, codec, bitrate, audio, and faststart — directly in
            your browser.
          </p>
        </div>
        <div className="outlined-chip">
          <ShieldCheck size={14} aria-hidden />
          100% Client-Side
        </div>
      </header>
      <QualityChecker />
    </div>
  );
}
