export function firstMonthCoupon() {
  const coupon = process.env.STRIPE_FIRST_MONTH_COUPON?.trim();
  return process.env.STRIPE_PRICE_MONTHLY && coupon && /^[\w-]+$/.test(coupon)
    ? coupon
    : undefined;
}
