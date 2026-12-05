// Default 5-day launch window from 5 Dec 2026 23:00 UTC.
// Override anytime via STRIPE_FIRST_MONTH_OFFER_ENDS_AT (ISO 8601 timestamp).
const DEFAULT_OFFER_ENDS_AT = '2026-12-10T23:59:59Z';

export function firstMonthOfferEndsAt(nowMs = Date.now()): string | null {
  const configured = process.env.STRIPE_FIRST_MONTH_OFFER_ENDS_AT?.trim();
  const raw = configured || DEFAULT_OFFER_ENDS_AT;
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed) || parsed <= nowMs) return null;
  return new Date(parsed).toISOString();
}

export function firstMonthCoupon(nowMs = Date.now()) {
  const coupon = process.env.STRIPE_FIRST_MONTH_COUPON?.trim();
  if (
    !process.env.STRIPE_PRICE_MONTHLY ||
    !coupon ||
    !/^[\w-]+$/.test(coupon)
  ) {
    return undefined;
  }
  const configuredEnd = process.env.STRIPE_FIRST_MONTH_OFFER_ENDS_AT?.trim();
  if (configuredEnd) {
    const endMs = Date.parse(configuredEnd);
    if (Number.isFinite(endMs) && endMs <= nowMs) return undefined;
  }
  return coupon;
}
