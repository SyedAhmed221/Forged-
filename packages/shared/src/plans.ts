export const premiumPlans = {
  monthly: { label: '1 month', amount: 900, months: 1 },
  quarterly: { label: '3 months', amount: 2400, months: 3 },
  halfYearly: { label: '6 months', amount: 4600, months: 6 },
  yearly: { label: '1 year', amount: 8000, months: 12 },
} as const;

export type PremiumPlan = keyof typeof premiumPlans;

export type PermanentAccountRole = 'owner' | 'promoter';

export const PERMANENT_ACCOUNT_ROLES: Readonly<
  Record<string, PermanentAccountRole>
> = {
  'jagofq@gmail.com': 'owner',
  'wvffles@gmail.com': 'owner',
  'isbathahmed@gmail.com': 'owner',
  'zimi3421@hotmail.com': 'promoter',
  'jolajones66@googlemail.com': 'promoter',
  'preston_walthall@yahoo.com': 'promoter',
  'popeyezwz@gmail.com': 'promoter',
};

export function isPermanentPremiumStatus(
  status: string | null | undefined,
): status is PermanentAccountRole {
  return status === 'owner' || status === 'promoter';
}

export function permanentRoleForEmail(
  email: string | null | undefined,
): PermanentAccountRole | null {
  if (!email) return null;
  return PERMANENT_ACCOUNT_ROLES[email.trim().toLowerCase()] ?? null;
}

export const firstMonthPercentOff = 50;
export const firstMonthPrice =
  (premiumPlans.monthly.amount * (100 - firstMonthPercentOff)) / 100;

export const PREMIUM_INPUT_BYTES = 400_000_000;

export function limitsFor(premium: boolean) {
  return premium
    ? {
        tier: 'premium' as const,
        daily: null,
        bytes: PREMIUM_INPUT_BYTES,
        shortEdge: 2160,
        longEdge: 3840,
        fps: 120,
      }
    : {
        tier: 'free' as const,
        daily: 1,
        bytes: 70_000_000,
        shortEdge: 1080,
        longEdge: 1920,
        fps: 60,
      };
}
