'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  RefreshCw,
  Unlink,
} from 'lucide-react';
import { api } from '../lib/client';
import type { DiscordLinkState } from '../lib/discord-link';
import { DISCORD_INVITE_URL, DiscordIcon } from './discord-icon';
import { Button } from './ui/button';

function roleBadge(state: DiscordLinkState): { label: string; tone: string } {
  if (!state.linked) {
    return state.premium
      ? { label: 'PREMIUM READY TO SYNC', tone: 'discord-pill-ready' }
      : { label: 'PREMIUM PERK', tone: 'discord-pill-muted' };
  }
  switch (state.roleStatus) {
    case 'active':
      return { label: '@PREMIUM ROLE ACTIVE', tone: 'discord-pill-active' };
    case 'not_in_server':
      return { label: 'NOT IN DISCORD SERVER', tone: 'discord-pill-warn' };
    case 'inactive':
      return { label: 'SUBSCRIPTION INACTIVE', tone: 'discord-pill-muted' };
    case 'error':
      return { label: 'ROLE SYNC PENDING SETUP', tone: 'discord-pill-warn' };
    default:
      return { label: 'SYNCING WITH FORGEBOT…', tone: 'discord-pill-ready' };
  }
}

export function DiscordRoleSync() {
  const [state, setState] = useState<DiscordLinkState>();
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async (signal?: AbortSignal) => {
    const next = await api<DiscordLinkState>('/api/account/discord', {
      signal,
    });
    if (!signal?.aborted) setState(next);
    return next;
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch(() => {
      if (!controller.signal.aborted) {
        setMessage('Sign in or refresh to manage Discord role sync.');
      }
    });
    return () => controller.abort();
  }, [load]);

  const awaitingLink = Boolean(state && !state.linked && state.pendingCode);
  const syncingRole = Boolean(
    state && state.linked && state.roleStatus === 'pending',
  );

  useEffect(() => {
    if (!awaitingLink && !syncingRole) return;
    let active = true;
    const timer = setInterval(() => {
      void load()
        .then((next) => {
          if (active && next.linked && awaitingLink) {
            setMessage(
              next.roleStatus === 'active'
                ? 'Discord linked and @Premium role assigned.'
                : 'Discord account linked! ForgeBot is syncing your role.',
            );
          }
        })
        .catch(() => {});
    }, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [awaitingLink, syncingRole, load]);

  async function generateCode() {
    if (busy) return;
    setBusy(true);
    setMessage('');
    setCopied(false);
    try {
      const next = await api<DiscordLinkState>('/api/account/discord', {
        method: 'POST',
      });
      setState(next);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function unlink() {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const next = await api<DiscordLinkState>('/api/account/discord', {
        method: 'DELETE',
      });
      setState(next);
      setMessage(
        'Discord unlinked. ForgeBot will remove the @Premium role automatically.',
      );
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function refreshStatus() {
    if (refreshing) return;
    setRefreshing(true);
    setMessage('');
    try {
      await load();
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setRefreshing(false);
    }
  }

  async function copyCommand(command: string) {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setMessage('Copy failed — select the command manually.');
    }
  }

  const command = state?.pendingCode ? `/link ${state.pendingCode}` : '';
  const badge = state ? roleBadge(state) : null;

  return (
    <section className="panel settings-section discord-sync-section">
      <div className="discord-sync-head">
        <h2>Discord role sync</h2>
        {badge && (
          <span className={`small-tag ${badge.tone}`}>{badge.label}</span>
        )}
      </div>

      {!state ? (
        <div className="setting-row">
          <div>
            <strong>Automatic @Premium Discord role</strong>
            <p>
              {message ||
                'Link your Discord account so ForgeBot assigns @Premium while your subscription is active.'}
            </p>
          </div>
        </div>
      ) : state.linked ? (
        <>
          <div className="setting-row">
            <div>
              <strong>Connected Discord account</strong>
              <p>
                Signed in as{' '}
                <span className="discord-handle">
                  @{state.discordUsername || state.discordUserId}
                </span>
                {state.roleSyncedAt
                  ? ` · Last synced ${new Date(state.roleSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : ''}
              </p>
              {state.roleStatus === 'not_in_server' && (
                <p>
                  You’re not in the Forge Quality Discord server yet. Join below
                  and ForgeBot will assign your @Premium role automatically.
                </p>
              )}
              {state.roleStatus === 'inactive' && !state.premium && (
                <p>
                  Your account is currently on the Free plan. Upgrade to
                  Premium to activate your @Premium role automatically.
                </p>
              )}
            </div>
            <div className="discord-sync-actions">
              {state.roleStatus === 'not_in_server' && (
                <Button asChild size="sm">
                  <a
                    href={DISCORD_INVITE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <DiscordIcon size={15} /> Join Discord{' '}
                    <ArrowUpRight size={14} />
                  </a>
                </Button>
              )}
              {!state.premium && (
                <Button asChild size="sm" variant="secondary">
                  <Link href="/subscription">
                    Upgrade to Premium <ArrowUpRight size={14} />
                  </Link>
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                disabled={refreshing || busy}
                onClick={() => void refreshStatus()}
              >
                <RefreshCw
                  size={14}
                  className={refreshing ? 'spin' : undefined}
                />
                Refresh
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void unlink()}
              >
                <Unlink size={14} /> Unlink
              </Button>
            </div>
          </div>
          {message && (
            <p role="status" className="discord-sync-note">
              {message}
            </p>
          )}
        </>
      ) : (
        <>
          <div className="setting-row">
            <div>
              <strong>Automatic @Premium role via ForgeBot</strong>
              <p>
                Link your Discord account to automatically receive the{' '}
                <strong>@Premium</strong> role in the Forge Quality server while
                your subscription is active. If cancelled, ForgeBot removes it
                automatically.
              </p>
            </div>
            {!state.pendingCode && (
              <Button
                disabled={busy}
                onClick={() => void generateCode()}
                className="button-discord"
              >
                <DiscordIcon size={16} />
                {busy ? 'Generating…' : 'Link Discord'}
              </Button>
            )}
          </div>

          {state.pendingCode && (
            <div className="discord-code-box">
              <div className="discord-code-header">
                <div>
                  <strong>Finish linking in Discord</strong>
                  <p>
                    1. Make sure you’ve joined the{' '}
                    <a
                      href={DISCORD_INVITE_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Forge Quality Discord
                    </a>
                    . 2. Run this private slash command in any channel (or paste
                    it in <code>#ask-forgebot</code>):
                  </p>
                </div>
              </div>
              <div className="discord-code-row">
                <code className="discord-code-value">{command}</code>
                <Button
                  size="sm"
                  onClick={() => void copyCommand(command)}
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? 'Copied' : 'Copy command'}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void generateCode()}
                >
                  New code
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void unlink()}
                >
                  Cancel
                </Button>
              </div>
              <p className="discord-code-hint" role="status">
                Waiting for ForgeBot confirmation… This page updates
                automatically once linked. Code expires in 15 minutes.
              </p>
            </div>
          )}

          {!state.premium && (
            <p className="discord-sync-note">
              You can link your Discord now — your <strong>@Premium</strong>{' '}
              role will activate automatically as soon as you{' '}
              <Link href="/subscription">subscribe to Premium</Link>.
            </p>
          )}
          {message && (
            <p role="status" className="discord-sync-note">
              {message}
            </p>
          )}
        </>
      )}
    </section>
  );
}
