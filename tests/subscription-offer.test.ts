import { afterEach, expect, it, vi } from 'vitest';
import { checkout } from '../apps/web/lib/billing';
import {
  firstMonthCoupon,
  firstMonthOfferEndsAt,
} from '../apps/web/lib/subscription-offer';

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock('../apps/web/lib/server', () => ({
  transaction: (
    _id: string,
    callback: (db: { query: typeof query }) => unknown,
  ) => callback({ query }),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it.each([
  { plan: 'monthly', prior: null, expected: 'intro' },
  { plan: 'monthly', prior: 'sub_previous', expected: null },
  { plan: 'quarterly', prior: null, expected: null },
])(
  'checks the first-month offer for $plan with previous subscription $prior',
  async ({ plan, prior, expected }) => {
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test_fixture');
    vi.stubEnv('STRIPE_PRICE_MONTHLY', 'price_monthly');
    vi.stubEnv('STRIPE_PRICE_QUARTERLY', 'price_quarterly');
    vi.stubEnv('STRIPE_FIRST_MONTH_COUPON', 'intro');
    vi.stubEnv(
      'STRIPE_FIRST_MONTH_OFFER_ENDS_AT',
      new Date(Date.now() + 86_400_000).toISOString(),
    );
    query.mockResolvedValue({
      rows: [
        {
          status: prior ? 'canceled' : 'free',
          stripe_customer_id: 'cus_test',
          stripe_subscription_id: prior,
          test_access_until: null,
          checkout_id: null,
        },
      ],
    });
    let discount: string | null | undefined;
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
      const path = new URL(input).pathname;
      if (path === '/v1/coupons/intro')
        return Response.json({
          valid: true,
          percent_off: 50,
          duration: 'once',
        });
      if (path === '/v1/checkout/sessions') {
        discount = (init.body as URLSearchParams).get('discounts[0][coupon]');
        return Response.json({
          id: 'cs_test_fixture',
          url: 'https://checkout.stripe.com/test',
        });
      }
      throw new Error(`Unexpected Stripe call: ${path}`);
    });
    const request = new Request('https://forged.example/api/billing/checkout', {
      method: 'POST',
      body: JSON.stringify({ plan }),
    });
    await expect(checkout(request, 'test-user')).resolves.toEqual({
      url: 'https://checkout.stripe.com/test',
    });
    expect(discount).toBe(expected);
  },
);

it('returns the 5-day default offer end date and respects STRIPE_FIRST_MONTH_OFFER_ENDS_AT', () => {
  vi.stubEnv('STRIPE_PRICE_MONTHLY', 'price_monthly');
  vi.stubEnv('STRIPE_FIRST_MONTH_COUPON', 'intro');

  expect(firstMonthOfferEndsAt(Date.parse('2026-12-06T00:00:00Z'))).toBe(
    '2026-12-10T23:59:59.000Z',
  );
  expect(firstMonthCoupon(Date.parse('2026-12-06T00:00:00Z'))).toBe('intro');
  expect(firstMonthOfferEndsAt(Date.parse('2026-12-11T00:00:00Z'))).toBeNull();
  expect(firstMonthCoupon(Date.parse('2026-12-11T00:00:00Z'))).toBeUndefined();

  vi.stubEnv('STRIPE_FIRST_MONTH_OFFER_ENDS_AT', '2026-12-15T12:00:00Z');
  expect(firstMonthOfferEndsAt(Date.parse('2026-12-12T00:00:00Z'))).toBe(
    '2026-12-15T12:00:00.000Z',
  );
  expect(firstMonthCoupon(Date.parse('2026-12-12T00:00:00Z'))).toBe('intro');
  expect(firstMonthCoupon(Date.parse('2026-12-16T00:00:00Z'))).toBeUndefined();
});
