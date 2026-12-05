import { expect, it, vi } from 'vitest';
import {
  firstMonthCampaignEmail,
  marketingUnsubscribeToken,
  unsubscribeUserId,
} from '../apps/web/lib/marketing-email';
import { GET, POST } from '../apps/web/app/api/marketing/unsubscribe/route';

const query = vi.hoisted(() => vi.fn());
vi.mock('../apps/web/lib/server', () => ({
  transaction: (
    _id: string,
    callback: (db: { query: typeof query }) => unknown,
  ) => callback({ query }),
}));

const user = '53abe6ae-5e98-4f2a-9983-a2c8c27349a1';
const secret = 'unsubscribe-test-secret-that-is-long-enough';

it('builds an offer email with a signed one-click unsubscribe link', () => {
  const token = marketingUnsubscribeToken(user, secret);
  const email = firstMonthCampaignEmail(
    'https://www.forgequality.co.uk',
    token,
  );
  expect(email.text).toContain('£4.50, then £9/month');
  expect(email.headers['List-Unsubscribe-Post']).toBe(
    'List-Unsubscribe=One-Click',
  );
  expect(email.text).toContain(email.headers['List-Unsubscribe'].slice(1, -1));
  expect(unsubscribeUserId(token, secret)).toBe(user);
  expect(
    unsubscribeUserId(token.replace('53abe6ae', '53abe6af'), secret),
  ).toBeNull();
});

it('keeps link previews read-only and unsubscribes only on a signed POST', async () => {
  vi.stubEnv('MARKETING_UNSUBSCRIBE_SECRET', secret);
  query.mockClear();
  try {
    const token = marketingUnsubscribeToken(user, secret);
    const link = `https://www.forgequality.co.uk/api/marketing/unsubscribe?token=${token}`;
    expect(GET(new Request(link)).status).toBe(200);
    expect(query).not.toHaveBeenCalled();
    expect(
      (await POST(new Request(link + 'bad', { method: 'POST' }))).status,
    ).toBe(400);
    expect(query).not.toHaveBeenCalled();
    expect((await POST(new Request(link, { method: 'POST' }))).status).toBe(
      200,
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('set opted_out_at=now()'),
      [user],
    );
  } finally {
    vi.unstubAllEnvs();
  }
});
