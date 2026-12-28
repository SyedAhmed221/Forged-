import { packLicence } from './policies';
export type Pack = {
  id: string;
  slug: string;
  name: string;
  description: string;
  details: string;
  priceMinor: number;
  priceMaxMinor?: number;
  currency: 'GBP' | 'USD' | 'EUR';
  images: { src: string; alt: string }[];
  contents: string[];
  sizeLabel: string;
  licence: string;
  fileKey: string;
  downloadName: string;
  active: boolean;
  fulfilment?: 'download' | 'service';
  pricingMode?: 'fixed' | 'quote';
  quoteQuestions?: string[];
  ctaLabel?: string;
  family?: string;
  packageLabel?: string;
  supportDetails?: string[];
  purchaseNotice?: string;
};

const images = [
  { src: '/packs/forge-quality.png', alt: 'Forge Quality silver logo' },
];
const maxContents = [
  'Our full step-by-step method',
  'Our recommended settings for every stage',
  'Everything you need to download, all in one place',
];
const maxDetails =
  'Stop letting TikTok crush your clips!\n\nYour clips deserve better than blurry uploads. The Max Quality Method is the exact process we use on our own content. It doesn’t just protect your quality, it enhances your footage so your clips look sharper, cleaner and smoother than when you recorded them.\n\nThen you post them in max quality, without TikTok’s usual compression killing the detail.';
const maxNotice =
  'All purchases are final and products are available immediately when purchase is made. Your statutory rights apply.';
const premiumSupport = [
  'Don’t want to figure it out alone? Premium gives you a dedicated 1-2-1 guide through the entire method, from the very first setup to your final export.',
  'We’ll take you through every step and explain what each setting does and why it matters. You won’t just copy settings, you’ll understand them. If you get stuck at any point, we’re there to get you unstuck.',
  'By the end, you’ll have the method running smoothly on your own setup, and clips that look better than ever.',
];
const pendingLicence = packLicence;

// Standard and Premium share the supplied PDF in the private
// forged-quality-packs bucket.
const catalog: Pack[] = [
  {
    id: 'max-quality-standard',
    slug: 'max-quality-pack',
    name: 'TikTok DLSS Quality Method (PC ONLY)',
    family: 'max-quality',
    packageLabel: 'Standard Package',
    description:
      'The Max Quality Method — our full step-by-step process, recommended settings and downloads in one place.',
    details: maxDetails,
    priceMinor: 7400,
    currency: 'GBP',
    images,
    contents: maxContents,
    sizeLabel: 'PDF guide · 18 pages · 1.16 MB · includes the download links.',
    licence: pendingLicence,
    fileKey: 'max-quality/tiktok-max-quality-method-75ee9ca42914b447.pdf',
    downloadName: 'Forge Quality - TikTok Max Quality Method.pdf',
    purchaseNotice: maxNotice,
    active: true,
  },
  {
    id: 'max-quality-premium',
    slug: 'max-quality-pack-premium',
    name: 'TikTok DLSS Quality Method (PC ONLY)',
    family: 'max-quality',
    packageLabel: 'Premium Package',
    description:
      'The full method with dedicated 1-2-1 support, from your first setup to your final export.',
    details: maxDetails,
    supportDetails: premiumSupport,
    priceMinor: 11500,
    currency: 'GBP',
    images,
    contents: [
      ...maxContents,
      'Step-by-step guidance: we work through the whole process with you, from installing the software to your final upload-ready export',
      'Help whenever you’re stuck: if something isn’t working, we’ll sort it with you',
      'Detailed colour grading support: we’ll help you dial in a grade that makes your clips pop and fits your style',
      'DLSS plugin support: full help installing, setting up and getting the most out of the DLSS 5 plugin',
    ],
    sizeLabel: 'PDF guide · 18 pages · 1.16 MB · includes the download links.',
    licence: pendingLicence,
    fileKey: 'max-quality/tiktok-max-quality-method-75ee9ca42914b447.pdf',
    downloadName: 'Forge Quality - TikTok Max Quality Method.pdf',
    purchaseNotice: maxNotice,
    active: true,
  },
  {
    id: 'blender-intro-edit',
    slug: 'blender-intro-edit',
    name: 'Blender Intros / Video Edits',
    packageLabel: 'Bespoke Quote',
    description:
      'Custom Blender 3D intros and bespoke video edits tailored to your project. Quoted individually from £80 to £300 based on workload and time consumption.',
    details:
      'Looking for a custom Blender 3D intro, cinematic sequence, or full bespoke edit? Every project is tailored around your clips, pacing, and creative direction.\n\nWe provide bespoke quotes ranging from £80 to £300 — pricing depends on project workload, complexity, length, and turnaround time.\n\nTo enquire about our editing work or Blender work, join our Discord server and create a quote ticket. A quick project form will load asking specific questions about your project so our team can review your brief and give you an accurate quote.',
    priceMinor: 8000,
    priceMaxMinor: 30000,
    currency: 'GBP',
    pricingMode: 'quote',
    images,
    contents: [
      'Custom 3D & editing work: Blender 3D intros, scenes, animations, and full bespoke video edits',
      'Bespoke pricing (£80 – £300): Quoted individually based on workload and time consumption',
      'Direct editor collaboration: 1-to-1 communication with our editors inside your private Discord ticket',
      'Upload-ready delivery: Exported in maximum quality for TikTok and social platforms',
    ],
    quoteQuestions: [
      'Service needed: Blender 3D Intro, Full Video Edit, or Both',
      'Project scope: Brief description, estimated video length, and footage readiness',
      'Song request (optional): Having a song ready helps speed up editing, or choose no preference',
      'Style references: Inspiration links from TikTok, YouTube, or similar edits',
      'Deadline & budget: Target turnaround, estimated budget (£80 – £300), and extra notes',
    ],
    sizeLabel:
      'Bespoke quote (£80 – £300) · Dependent on workload and time consumption · Arranged via Discord ticket form.',
    licence:
      'For your own use on personal or commercial content once your bespoke project is completed and delivered.',
    fulfilment: 'service',
    ctaLabel: 'Enquire & get a quote',
    fileKey: '',
    downloadName: '',
    active: true,
  },
];

export const packAvailable = (pack: Pack) =>
  pack.pricingMode !== 'quote' &&
  (pack.fulfilment === 'service' || Boolean(pack.fileKey));
export const activePacks = () => catalog.filter((pack) => pack.active);
export const storefrontPacks = () =>
  activePacks().filter(
    (pack, index, packs) =>
      !pack.family ||
      packs.findIndex((other) => other.family === pack.family) === index,
  );
export const packageOptions = (pack: Pack) =>
  pack.family
    ? activePacks().filter((other) => other.family === pack.family)
    : [pack];
export const packById = (id: string) =>
  activePacks().find((pack) => pack.id === id);
export const packBySlug = (slug: string) =>
  activePacks().find((pack) => pack.slug === slug);

export function packPrice(
  pack: Pick<Pack, 'priceMinor' | 'priceMaxMinor' | 'currency'>,
) {
  if (pack.priceMaxMinor && pack.priceMaxMinor > pack.priceMinor) {
    const wholeBounds =
      pack.priceMinor % 100 === 0 && pack.priceMaxMinor % 100 === 0;
    const fmt = new Intl.NumberFormat('en-GB', {
      style: 'currency',
      currency: pack.currency,
      minimumFractionDigits: wholeBounds ? 0 : 2,
      maximumFractionDigits: wholeBounds ? 0 : 2,
    });
    return `${fmt.format(pack.priceMinor / 100)} – ${fmt.format(pack.priceMaxMinor / 100)}`;
  }
  return new Intl.NumberFormat('en-GB', {
    style: 'currency',
    currency: pack.currency,
  }).format(pack.priceMinor / 100);
}
