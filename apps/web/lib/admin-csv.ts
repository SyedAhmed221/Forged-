import {
  premiumPlans,
  type PremiumPlan,
} from '../../../packages/shared/src/plans';

export type { PremiumPlan };

export type RawUserBillingRow = {
  userId: string;
  email: string;
  signedUpAt: string | null;
  lastSignInAt: string | null;
  billingStatus: string;
  accessUntil: string | null;
  testAccessUntil: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  premiumTier?: PremiumPlan | null;
};

export type AdminUserRecord = Omit<RawUserBillingRow, 'premiumTier'> & {
  plan: 'premium' | 'free';
  accessSource: 'owner' | 'promoter' | 'subscription' | 'test' | 'none';
  premiumTier: PremiumPlan | null;
};

export type PremiumTierCounts = Record<PremiumPlan, number> & {
  unknown: number;
};

export type AdminUsersSummary = {
  totalUsers: number;
  premiumUsers: number;
  freeUsers: number;
  conversionRate: number;
  activeSubscriptions: number;
  ownerUsers: number;
  promoterUsers: number;
  testAccessUsers: number;
  premiumTierCounts: PremiumTierCounts;
};

export type AdminPackOrderRecord = {
  id: string;
  productId: string;
  productName: string;
  buyerEmail: string | null;
  status: string;
  currency: string;
  priceMinor: number;
  catalogPriceMinor: number | null;
  discountMinor: number;
  promoCode: string | null;
  downloadCount: number;
  createdAt: string | null;
  paidAt: string | null;
  stripeCheckoutId: string | null;
  isPrivateTest: boolean;
};

export type AdminPacksPayload = {
  configured: boolean;
  error?: string;
  promoCodesIncomplete?: boolean;
  summary: {
    paidCount: number;
    pendingCount: number;
    refundedCount: number;
    discountedPaidCount: number;
    revenueByCurrency: Record<string, number>;
  } | null;
  orders: AdminPackOrderRecord[];
};

export type AdminOverviewPayload = {
  generatedAt: string;
  summary: AdminUsersSummary;
  users: AdminUserRecord[];
  subscriptionTiersIncomplete?: boolean;
  packs: AdminPacksPayload;
};

export function premiumTierLabel(tier: PremiumPlan | null | undefined): string {
  if (!tier || !Object.hasOwn(premiumPlans, tier)) return '';
  return premiumPlans[tier].label;
}

export function formatCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildUsersCsv(users: AdminUserRecord[]): string {
  const header = [
    'email',
    'plan',
    'premium_tier',
    'billing_status',
    'access_source',
    'access_until',
    'test_access_until',
    'signed_up_at',
    'last_sign_in_at',
  ];
  const lines = [header.join(',')];
  for (const record of users) {
    lines.push(
      [
        record.email,
        record.plan,
        premiumTierLabel(record.premiumTier),
        record.billingStatus,
        record.accessSource,
        record.accessUntil ?? '',
        record.testAccessUntil ?? '',
        record.signedUpAt ?? '',
        record.lastSignInAt ?? '',
      ]
        .map(formatCsvCell)
        .join(','),
    );
  }
  return lines.join('\r\n');
}

export function buildPackOrdersCsv(orders: AdminPackOrderRecord[]): string {
  const header = [
    'order_id',
    'buyer_email',
    'product_name',
    'status',
    'currency',
    'amount_paid',
    'discount_amount',
    'promo_code',
    'downloads',
    'paid_at',
    'created_at',
  ];
  const lines = [header.join(',')];
  for (const order of orders) {
    lines.push(
      [
        order.id,
        order.buyerEmail ?? '',
        order.productName,
        order.status,
        order.currency,
        (order.priceMinor / 100).toFixed(2),
        (order.discountMinor / 100).toFixed(2),
        order.promoCode,
        order.downloadCount,
        order.paidAt ?? '',
        order.createdAt ?? '',
      ]
        .map(formatCsvCell)
        .join(','),
    );
  }
  return lines.join('\r\n');
}
