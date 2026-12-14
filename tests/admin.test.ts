import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  adminEmails,
  buildPackOrdersCsv,
  buildUsersCsv,
  computeUserPlan,
  formatCsvCell,
  isAdminIdentity,
  resolvePremiumTierFromStripeSubscription,
  summarizeUsers,
  type RawUserBillingRow,
} from '../apps/web/lib/admin';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('Admin access allowlist', () => {
  it('parses comma-separated ADMIN_EMAILS case-insensitively and deduplicates', () => {
    vi.stubEnv(
      'ADMIN_EMAILS',
      ' Client@ForgeQuality.co.uk , owner@example.com, client@forgequality.co.uk , ',
    );
    expect(adminEmails()).toEqual([
      'client@forgequality.co.uk',
      'owner@example.com',
    ]);
  });

  it('requires both an allowlisted email and a confirmed email address', () => {
    vi.stubEnv('ADMIN_EMAILS', 'client@forgequality.co.uk');
    expect(
      isAdminIdentity({
        id: 'u1',
        email: 'Client@ForgeQuality.co.uk',
        email_confirmed_at: '2026-11-01T00:00:00Z',
      }),
    ).toBe(true);
    expect(
      isAdminIdentity({
        id: 'u2',
        email: 'client@forgequality.co.uk',
      }),
    ).toBe(false);
    expect(
      isAdminIdentity({
        id: 'u3',
        email: 'random@example.com',
        email_confirmed_at: '2026-11-01T00:00:00Z',
      }),
    ).toBe(false);
    vi.stubEnv('ADMIN_EMAILS', '');
    expect(
      isAdminIdentity({
        id: 'u1',
        email: 'client@forgequality.co.uk',
        email_confirmed_at: '2026-11-01T00:00:00Z',
      }),
    ).toBe(false);
  });
});

describe('Admin user tier classification', () => {
  const now = Date.parse('2026-11-24T12:00:00Z');
  const base: RawUserBillingRow = {
    userId: 'u-base',
    email: 'user@example.com',
    signedUpAt: '2026-11-01T10:00:00Z',
    lastSignInAt: '2026-11-20T10:00:00Z',
    billingStatus: 'free',
    accessUntil: null,
    testAccessUntil: null,
    stripeCustomerId: null,
    stripeSubscriptionId: null,
  };

  it('matches billing.ts entitlement rules for active, trialing, expired, canceled, and test access', () => {
    expect(
      computeUserPlan(
        {
          ...base,
          billingStatus: 'active',
          accessUntil: '2026-12-01T00:00:00Z',
        },
        now,
      ),
    ).toMatchObject({ plan: 'premium', accessSource: 'subscription' });

    expect(
      computeUserPlan(
        {
          ...base,
          billingStatus: 'trialing',
          accessUntil: '2026-11-25T00:00:00Z',
        },
        now,
      ),
    ).toMatchObject({ plan: 'premium', accessSource: 'subscription' });

    expect(
      computeUserPlan(
        {
          ...base,
          billingStatus: 'active',
          accessUntil: '2026-11-20T00:00:00Z',
        },
        now,
      ),
    ).toMatchObject({ plan: 'free', accessSource: 'none' });

    expect(
      computeUserPlan(
        {
          ...base,
          billingStatus: 'canceled',
          accessUntil: '2026-12-01T00:00:00Z',
        },
        now,
      ),
    ).toMatchObject({ plan: 'free', accessSource: 'none' });

    expect(
      computeUserPlan(
        {
          ...base,
          billingStatus: 'free',
          testAccessUntil: '2026-12-01T00:00:00Z',
        },
        now,
      ),
    ).toMatchObject({ plan: 'premium', accessSource: 'test' });

    for (const ownerEmail of [
      'jagofq@gmail.com',
      'wvffles@gmail.com',
      'isbathahmed@gmail.com',
    ]) {
      expect(
        computeUserPlan(
          {
            ...base,
            email: ownerEmail,
            billingStatus: 'free',
            testAccessUntil: '2026-12-01T00:00:00Z',
          },
          now,
        ),
      ).toMatchObject({
        plan: 'premium',
        accessSource: 'owner',
        billingStatus: 'owner',
        accessUntil: null,
        testAccessUntil: null,
      });
    }

    for (const promoterEmail of [
      'Zimi3421@hotmail.com',
      'jolajones66@googlemail.com',
      'preston_walthall@yahoo.com',
      'popeyezwz@gmail.com',
    ]) {
      expect(
        computeUserPlan(
          {
            ...base,
            email: promoterEmail,
            billingStatus: 'free',
            testAccessUntil: '2026-12-01T00:00:00Z',
          },
          now,
        ),
      ).toMatchObject({
        plan: 'premium',
        accessSource: 'promoter',
        billingStatus: 'promoter',
        accessUntil: null,
        testAccessUntil: null,
      });
    }
  });

  it('computes accurate summary counts, premium tier breakdown, and conversion rate', () => {
    const records = [
      computeUserPlan(
        {
          ...base,
          userId: '1',
          billingStatus: 'active',
          accessUntil: '2026-12-01T00:00:00Z',
          premiumTier: 'monthly',
        },
        now,
      ),
      computeUserPlan(
        {
          ...base,
          userId: '1b',
          billingStatus: 'active',
          accessUntil: '2027-02-01T00:00:00Z',
          premiumTier: 'quarterly',
        },
        now,
      ),
      computeUserPlan(
        {
          ...base,
          userId: '1c',
          billingStatus: 'active',
          accessUntil: '2027-11-01T00:00:00Z',
          premiumTier: 'yearly',
        },
        now,
      ),
      computeUserPlan(
        {
          ...base,
          userId: '2',
          billingStatus: 'free',
          testAccessUntil: '2026-12-01T00:00:00Z',
        },
        now,
      ),
      computeUserPlan({ ...base, userId: '3', email: 'jagofq@gmail.com' }, now),
      computeUserPlan(
        { ...base, userId: '4', email: 'zimi3421@hotmail.com' },
        now,
      ),
      computeUserPlan({ ...base, userId: '5' }, now),
      computeUserPlan({ ...base, userId: '6' }, now),
      computeUserPlan({ ...base, userId: '7' }, now),
      computeUserPlan({ ...base, userId: '8' }, now),
    ];
    expect(summarizeUsers(records)).toEqual({
      totalUsers: 10,
      premiumUsers: 6,
      freeUsers: 4,
      conversionRate: 60,
      activeSubscriptions: 3,
      ownerUsers: 1,
      promoterUsers: 1,
      testAccessUsers: 1,
      premiumTierCounts: {
        monthly: 1,
        quarterly: 1,
        halfYearly: 0,
        yearly: 1,
        unknown: 0,
      },
    });
  });

  it('resolves Stripe subscription tiers by configured price ID, recurring interval, and metadata', () => {
    const env = {
      STRIPE_PRICE_MONTHLY: 'price_m',
      STRIPE_PRICE_QUARTERLY: 'price_q',
      STRIPE_PRICE_HALFYEARLY: 'price_h',
      STRIPE_PRICE_YEARLY: 'price_y',
    } as unknown as NodeJS.ProcessEnv;

    expect(
      resolvePremiumTierFromStripeSubscription(
        { id: 'sub_1', items: { data: [{ price: { id: 'price_q' } }] } },
        env,
      ),
    ).toBe('quarterly');

    expect(
      resolvePremiumTierFromStripeSubscription(
        {
          id: 'sub_2',
          items: {
            data: [
              {
                price: {
                  id: 'price_legacy_6m',
                  recurring: { interval: 'month', interval_count: 6 },
                },
              },
            ],
          },
        },
        env,
      ),
    ).toBe('halfYearly');

    expect(
      resolvePremiumTierFromStripeSubscription(
        {
          id: 'sub_3',
          items: {
            data: [
              {
                price: {
                  id: 'price_legacy_1y',
                  recurring: { interval: 'year', interval_count: 1 },
                },
              },
            ],
          },
        },
        env,
      ),
    ).toBe('yearly');

    expect(
      resolvePremiumTierFromStripeSubscription(
        {
          id: 'sub_4',
          metadata: { forged_plan: 'monthly' },
          items: { data: [] },
        },
        env,
      ),
    ).toBe('monthly');

    expect(
      resolvePremiumTierFromStripeSubscription(
        { id: 'sub_5', items: { data: [{ price: { id: 'price_unknown' } }] } },
        env,
      ),
    ).toBeNull();
  });
});

describe('Admin CSV export safety', () => {
  it('escapes commas/quotes and neutralizes spreadsheet formula prefixes', () => {
    expect(formatCsvCell('plain@example.com')).toBe('plain@example.com');
    expect(formatCsvCell('=HYPERLINK("http://evil")')).toBe(
      `"'=HYPERLINK(""http://evil"")"`,
    );
    expect(formatCsvCell('+cmd')).toBe("'+cmd");
    expect(formatCsvCell('a, b')).toBe('"a, b"');

    const usersCsv = buildUsersCsv([
      {
        userId: '1',
        email: 'buyer@example.com',
        signedUpAt: '2026-11-01T00:00:00Z',
        lastSignInAt: null,
        billingStatus: 'active',
        accessUntil: '2026-12-01T00:00:00Z',
        testAccessUntil: null,
        stripeCustomerId: null,
        stripeSubscriptionId: null,
        plan: 'premium',
        accessSource: 'subscription',
        premiumTier: 'quarterly',
      },
    ]);
    expect(usersCsv.split('\r\n')).toHaveLength(2);
    expect(usersCsv).toContain(
      'buyer@example.com,premium,3 months,active,subscription,2026-12-01T00:00:00Z,,2026-11-01T00:00:00Z,',
    );

    const packsCsv = buildPackOrdersCsv([
      {
        id: 'order-1',
        productId: 'max-quality-standard',
        productName: 'TikTok DLSS Quality Method — Standard',
        buyerEmail: 'buyer@example.com',
        status: 'paid',
        currency: 'GBP',
        priceMinor: 6660,
        catalogPriceMinor: 7400,
        discountMinor: 740,
        promoCode: 'blazedd',
        downloadCount: 2,
        createdAt: '2026-11-20T12:00:00Z',
        paidAt: '2026-11-20T12:01:00Z',
        stripeCheckoutId: 'cs_test_123',
        isPrivateTest: false,
      },
    ]);
    expect(packsCsv.split('\r\n')[0]).toContain('discount_amount,promo_code,');
    expect(packsCsv).toContain('66.60,7.40,blazedd,2');
  });
});
