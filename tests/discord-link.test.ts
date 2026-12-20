import { describe, expect, it } from 'vitest';
import {
  formatDiscordLinkState,
  generateDiscordLinkCode,
  normalizeDiscordLinkCode,
} from '../apps/web/lib/discord-link';

describe('discord link helpers', () => {
  it('generates unambiguous FQ-XXXX-XXXX verification codes', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 20; i++) {
      const code = generateDiscordLinkCode();
      expect(code).toMatch(/^FQ-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      expect(code).not.toMatch(/[01IO]/);
      seen.add(code);
    }
    expect(seen.size).toBe(20);
  });

  it('normalizes valid codes and rejects malformed inputs', () => {
    expect(normalizeDiscordLinkCode('  fq-ab23-cd45  ')).toBe('FQ-AB23-CD45');
    expect(normalizeDiscordLinkCode('FQ-7K9M-2P4X')).toBe('FQ-7K9M-2P4X');
    expect(normalizeDiscordLinkCode('invalid')).toBeNull();
    expect(normalizeDiscordLinkCode('FQ-0000-1111')).toBeNull();
    expect(normalizeDiscordLinkCode('')).toBeNull();
  });

  it('formats unlinked, pending-code, expired-code, and linked states cleanly', () => {
    const now = Date.parse('2026-12-20T23:00:00.000Z');

    const empty = formatDiscordLinkState(
      undefined,
      { premium: true, status: 'active' },
      now,
    );
    expect(empty).toMatchObject({
      linked: false,
      premium: true,
      planStatus: 'active',
      roleStatus: 'unlinked',
      pendingCode: null,
    });

    const pending = formatDiscordLinkState(
      {
        discord_user_id: null,
        discord_username: null,
        link_code: 'FQ-7K9M-2P4X',
        link_code_expires_at: '2026-12-20T23:15:00.000Z',
        linked_at: null,
        role_synced_at: null,
        role_status: 'unlinked',
      },
      { premium: true, status: 'active' },
      now,
    );
    expect(pending.pendingCode).toBe('FQ-7K9M-2P4X');
    expect(pending.linked).toBe(false);

    const expired = formatDiscordLinkState(
      {
        discord_user_id: null,
        discord_username: null,
        link_code: 'FQ-7K9M-2P4X',
        link_code_expires_at: '2026-12-20T22:59:59.000Z',
        linked_at: null,
        role_synced_at: null,
        role_status: 'unlinked',
      },
      { premium: false, status: 'free' },
      now,
    );
    expect(expired.pendingCode).toBeNull();
    expect(expired.pendingCodeExpiresAt).toBeNull();

    const linked = formatDiscordLinkState(
      {
        discord_user_id: '123456789012345678',
        discord_username: 'creator_handle',
        link_code: null,
        link_code_expires_at: null,
        linked_at: '2026-12-20T22:30:00.000Z',
        role_synced_at: '2026-12-20T22:31:00.000Z',
        role_status: 'active',
      },
      { premium: true, status: 'active' },
      now,
    );
    expect(linked).toMatchObject({
      linked: true,
      discordUserId: '123456789012345678',
      discordUsername: 'creator_handle',
      roleStatus: 'active',
      pendingCode: null,
    });
  });
});
