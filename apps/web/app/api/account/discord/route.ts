import { AppError } from '@tikquick/shared';
import { entitlement } from '../../../../lib/billing';
import {
  DISCORD_LINK_CODE_TTL_MS,
  formatDiscordLinkState,
  generateDiscordLinkCode,
  type DiscordLinkRow,
} from '../../../../lib/discord-link';
import { endpoint, transaction } from '../../../../lib/server';

const SELECT_LINK_SQL = `select
  discord_user_id,
  discord_username,
  link_code,
  link_code_expires_at,
  linked_at,
  role_synced_at,
  role_status
from discord_links
where user_id = $1`;

function planSummary(plan: Awaited<ReturnType<typeof entitlement>>) {
  return {
    premium: plan.tier === 'premium',
    status: String(plan.status || 'free'),
  };
}

export const GET = endpoint(async (_request, userId, identity) => {
  const plan = planSummary(await entitlement(userId, identity.email));
  try {
    return await transaction(userId, async (db) => {
      const { rows } = await db.query<DiscordLinkRow>(SELECT_LINK_SQL, [
        userId,
      ]);
      return formatDiscordLinkState(rows[0], plan);
    });
  } catch (error) {
    if ((error as { code?: string })?.code === '42P01') {
      return formatDiscordLinkState(undefined, plan);
    }
    throw error;
  }
});

export const POST = endpoint(async (_request, userId, identity) => {
  const plan = planSummary(await entitlement(userId, identity.email));
  return transaction(userId, async (db) => {
    const expiresAt = new Date(Date.now() + DISCORD_LINK_CODE_TTL_MS);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateDiscordLinkCode();
      try {
        const { rows } = await db.query<DiscordLinkRow>(
          `insert into discord_links (
             user_id,
             link_code,
             link_code_expires_at,
             role_status,
             updated_at
           )
           values ($1, $2, $3, 'unlinked', now())
           on conflict (user_id) do update set
             revoke_discord_user_id = coalesce(
               discord_links.discord_user_id,
               discord_links.revoke_discord_user_id
             ),
             discord_user_id = null,
             discord_username = null,
             linked_at = null,
             role_synced_at = null,
             link_code = excluded.link_code,
             link_code_expires_at = excluded.link_code_expires_at,
             role_status = 'unlinked',
             updated_at = now()
           returning
             discord_user_id,
             discord_username,
             link_code,
             link_code_expires_at,
             linked_at,
             role_synced_at,
             role_status`,
          [userId, code, expiresAt],
        );
        return formatDiscordLinkState(rows[0], plan);
      } catch (error) {
        const pgCode = (error as { code?: string })?.code;
        if (pgCode === '23505' && attempt < 4) continue;
        throw error;
      }
    }
    throw new AppError(
      'DISCORD_LINK_ERROR',
      'Could not generate a link code. Please try again.',
      500,
    );
  });
});

export const DELETE = endpoint(async (_request, userId, identity) => {
  const plan = planSummary(await entitlement(userId, identity.email));
  return transaction(userId, async (db) => {
    const { rows } = await db.query<DiscordLinkRow>(
      `update discord_links
       set
         revoke_discord_user_id = coalesce(discord_user_id, revoke_discord_user_id),
         discord_user_id = null,
         discord_username = null,
         link_code = null,
         link_code_expires_at = null,
         linked_at = null,
         role_synced_at = null,
         role_status = 'unlinked',
         updated_at = now()
       where user_id = $1
       returning
         discord_user_id,
         discord_username,
         link_code,
         link_code_expires_at,
         linked_at,
         role_synced_at,
         role_status`,
      [userId],
    );
    return formatDiscordLinkState(rows[0], plan);
  });
});
