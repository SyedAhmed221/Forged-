import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  firstMonthPrice,
  premiumPlans,
} from '../../../packages/shared/src/plans';

const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const firstMonthCampaign = 'premium-first-month-50-v1';

function signature(userId: string, secret: string) {
  return createHmac('sha256', secret)
    .update(`forged:marketing-unsubscribe:v1:${userId}`)
    .digest('hex');
}

export function marketingUnsubscribeToken(userId: string, secret: string) {
  return `${userId}.${signature(userId, secret)}`;
}

export function unsubscribeUserId(token: string, secret: string) {
  const [id, hash, extra] = token.split('.');
  if (
    extra !== undefined ||
    !idPattern.test(id) ||
    !/^[a-f0-9]{64}$/.test(hash ?? '')
  )
    return null;
  return timingSafeEqual(
    Buffer.from(hash, 'hex'),
    Buffer.from(signature(id, secret), 'hex'),
  )
    ? id
    : null;
}

export function firstMonthCampaignEmail(origin: string, token: string) {
  const unsubscribe = new URL('/api/marketing/unsubscribe', origin);
  unsubscribe.searchParams.set('token', token);
  const monthly = new URL('/subscription#monthly-plan', origin);
  return {
    subject: 'Get 50% off your first month of Forged Premium',
    text: [
      `Your first month of Forged Premium is £${(firstMonthPrice / 100).toFixed(2)}, then £${premiumPlans.monthly.amount / 100}/month.`,
      'Get unlimited uploads, support for videos up to 400 MB without re-encoding, and up to 4K at 120 FPS.',
      'The discount applies automatically at checkout for first-time subscribers on the monthly plan. Cancel anytime.',
      `Get half-price Premium: ${monthly.href}`,
      `You signed up for offer emails from Forge Quality. Unsubscribe: ${unsubscribe.href}`,
    ].join('\n\n'),
    headers: {
      'List-Unsubscribe': `<${unsubscribe.href}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}
