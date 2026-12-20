import { randomBytes } from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_PATTERN = /^FQ-[A-Z2-9]{4}-[A-Z2-9]{4}$/;

export const DISCORD_LINK_CODE_TTL_MS = 15 * 60 * 1000;

export type DiscordRoleStatus =
  | 'unlinked'
  | 'pending'
  | 'active'
  | 'inactive'
  | 'not_in_server'
  | 'error';

export type DiscordLinkRow = {
  discord_user_id: string | null;
  discord_username: string | null;
  link_code: string | null;
  link_code_expires_at: string | Date | null;
  linked_at: string | Date | null;
  role_synced_at: string | Date | null;
  role_status: string | null;
};

export type DiscordLinkState = {
  linked: boolean;
  premium: boolean;
  planStatus: string;
  discordUserId: string | null;
  discordUsername: string | null;
  linkedAt: string | null;
  roleStatus: DiscordRoleStatus;
  roleSyncedAt: string | null;
  pendingCode: string | null;
  pendingCodeExpiresAt: string | null;
};

export function generateDiscordLinkCode(): string {
  const bytes = randomBytes(8);
  let chars = '';
  for (let i = 0; i < 8; i++) {
    chars += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return `FQ-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

export function normalizeDiscordLinkCode(input: string): string | null {
  const cleaned = input.trim().toUpperCase().replace(/\s+/g, '');
  return CODE_PATTERN.test(cleaned) ? cleaned : null;
}

function toIso(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

const VALID_ROLE_STATUSES = new Set<DiscordRoleStatus>([
  'unlinked',
  'pending',
  'active',
  'inactive',
  'not_in_server',
  'error',
]);

export function formatDiscordLinkState(
  row: DiscordLinkRow | undefined,
  entitlement: { premium: boolean; status: string },
  now = Date.now(),
): DiscordLinkState {
  const linked = Boolean(row?.discord_user_id);
  const codeExpiresIso = toIso(row?.link_code_expires_at);
  const codeValid =
    !linked &&
    Boolean(row?.link_code) &&
    Boolean(codeExpiresIso) &&
    new Date(codeExpiresIso!).getTime() > now;

  const rawStatus = row?.role_status as DiscordRoleStatus | undefined;
  const roleStatus: DiscordRoleStatus = linked
    ? rawStatus && VALID_ROLE_STATUSES.has(rawStatus) && rawStatus !== 'unlinked'
      ? rawStatus
      : 'pending'
    : 'unlinked';

  return {
    linked,
    premium: entitlement.premium,
    planStatus: entitlement.status,
    discordUserId: linked ? row?.discord_user_id ?? null : null,
    discordUsername: linked ? row?.discord_username ?? null : null,
    linkedAt: linked ? toIso(row?.linked_at) : null,
    roleStatus,
    roleSyncedAt: linked ? toIso(row?.role_synced_at) : null,
    pendingCode: codeValid ? row?.link_code ?? null : null,
    pendingCodeExpiresAt: codeValid ? codeExpiresIso : null,
  };
}
