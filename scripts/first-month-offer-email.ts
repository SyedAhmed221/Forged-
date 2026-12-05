import { Pool } from 'pg';
import { databaseOptions } from '../packages/shared/src/database';
import { firstMonthCoupon } from '../apps/web/lib/subscription-offer';
import {
  firstMonthCampaign,
  firstMonthCampaignEmail,
  marketingUnsubscribeToken,
} from '../apps/web/lib/marketing-email';

const eligible = `
  from public.marketing_email_preferences p
  join auth.users u on u.id=p.user_id
  left join public.billing_accounts b on b.user_id=p.user_id
  where p.opted_out_at is null
    and u.email_confirmed_at is not null and lower(u.email)=p.email
    and coalesce(b.status,'free')='free' and b.stripe_subscription_id is null
    and (b.test_access_until is null or b.test_access_until<=now())
    and not exists (
      select 1 from public.marketing_campaign_deliveries d
      where d.user_id=p.user_id and d.campaign=$1
    )`;

async function run() {
  const args = process.argv.slice(2);
  const sending = args.length === 1 && args[0] === '--send';
  if (args.length && !sending)
    throw new Error('Use no arguments for a preview or --send for delivery.');
  const databaseUrl = process.env.MARKETING_DATABASE_URL;
  const secret = process.env.MARKETING_UNSUBSCRIBE_SECRET;
  const key = process.env.MARKETING_RESEND_API_KEY;
  const from = process.env.MARKETING_EMAIL_FROM;
  const origin = process.env.APP_URL || 'https://www.forgequality.co.uk';
  if (!databaseUrl)
    throw new Error(
      'MARKETING_DATABASE_URL is required to count the eligible audience.',
    );
  if (sending) {
    if (
      !secret ||
      secret.length < 32 ||
      !key ||
      !from ||
      new URL(origin).protocol !== 'https:' ||
      !firstMonthCoupon()
    )
      throw new Error(
        'Live offer, HTTPS app URL, unsubscribe secret and verified marketing sender are required.',
      );
    const live = await fetch(new URL('/', origin), {
      signal: AbortSignal.timeout(10_000),
      redirect: 'error',
    });
    if (
      !live.ok ||
      !(await live.text()).includes('Your first month of Premium is half price')
    )
      throw new Error(
        'The offer could not be confirmed on the current subscription page.',
      );
  }
  const pool = new Pool(
    databaseOptions(databaseUrl, process.env.MARKETING_DATABASE_CA_CERT_PEM),
  );
  try {
    const { rows } = await pool.query<{ count: number }>(
      `select count(*)::int ${eligible}`,
      [firstMonthCampaign],
    );
    const count = rows[0].count;
    if (!sending) {
      const message = firstMonthCampaignEmail(origin, 'preview-token');
      console.log(
        `${count} eligible opted-in recipient(s). Preview only.\n\n${message.subject}\n\n${message.text}`,
      );
      return;
    }
    let sent = 0;
    while (sent < count) {
      const { rows } = await pool.query<{ user_id: string; email: string }>(
        `with recipient as (
          select p.user_id,p.email ${eligible} order by p.user_id limit 1
        ), claimed as (
          insert into public.marketing_campaign_deliveries(campaign,user_id)
          select $1,user_id from recipient on conflict do nothing returning user_id
        ) select recipient.* from recipient join claimed using (user_id)`,
        [firstMonthCampaign],
      );
      const recipient = rows[0];
      if (!recipient) break;
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `${firstMonthCampaign}-${recipient.user_id}`,
        },
        body: JSON.stringify({
          from,
          to: [recipient.email],
          ...firstMonthCampaignEmail(
            origin,
            marketingUnsubscribeToken(recipient.user_id, secret!),
          ),
        }),
      });
      if (!response.ok)
        throw new Error(
          `Resend returned HTTP ${response.status} after ${sent} delivery request(s). Review the claimed row before retrying.`,
        );
      const result = await response.json();
      if (typeof result.id !== 'string')
        throw new Error(
          'Resend did not return a delivery ID. Review the claimed row before retrying.',
        );
      await pool.query(
        'update public.marketing_campaign_deliveries set resend_id=$3 where campaign=$1 and user_id=$2',
        [firstMonthCampaign, recipient.user_id, result.id],
      );
      sent++;
      // Stay under Resend's default rate limit.
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    console.log(`Resend accepted ${sent} delivery request(s).`);
  } finally {
    await pool.end();
  }
}

run().catch((error: Error & { code?: string }) => {
  // PostgreSQL failures can include connection details or customer data.
  console.error(
    error.code ? `Campaign stopped (${error.code}).` : error.message,
  );
  process.exitCode = 1;
});
