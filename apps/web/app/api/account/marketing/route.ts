import { AppError } from '@tikquick/shared';
import { z } from 'zod';
import { endpoint, transaction } from '../../../../lib/server';

export const GET = endpoint(async (_request, userId, identity) =>
  transaction(userId, async (db) => {
    const { rowCount } = await db.query(
      'select 1 from marketing_email_preferences where user_id=$1 and email=$2 and opted_out_at is null',
      [userId, identity.email?.toLowerCase() ?? null],
    );
    return { optedIn: Boolean(rowCount) };
  }),
);

export const POST = endpoint(async (request, userId, identity) => {
  const { optedIn } = z
    .strictObject({ optedIn: z.boolean() })
    .parse(await request.json());
  if (optedIn && (!identity.email || !identity.email_confirmed_at))
    throw new AppError(
      'EMAIL_UNVERIFIED',
      'Verify your email address before subscribing.',
      409,
    );

  return transaction(userId, async (db) => {
    if (optedIn) {
      await db.query(
        'insert into marketing_email_preferences (user_id,email) values ($1,$2) on conflict (user_id) do update set email=excluded.email,opted_in_at=now(),opted_out_at=null where marketing_email_preferences.opted_out_at is not null or marketing_email_preferences.email<>excluded.email',
        [userId, identity.email!.toLowerCase()],
      );
    } else {
      await db.query(
        'update marketing_email_preferences set opted_out_at=now() where user_id=$1 and opted_out_at is null',
        [userId],
      );
    }
    return { optedIn };
  });
});
