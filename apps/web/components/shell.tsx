'use client';
import Link, { type LinkProps } from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import {
  LayoutDashboard,
  WandSparkles,
  History,
  ChartNoAxesColumnIncreasing,
  Settings,
  ArrowUpRight,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  ChevronRight,
  Package,
  Users,
  ScanSearch,
} from 'lucide-react';
import { authClient } from '../lib/client';
import { Button } from './ui/button';
import { BrandLogo } from './brand-logo';
import { DISCORD_INVITE_URL, DiscordIcon } from './discord-icon';
import { FirstMonthOfferDialog } from './first-month-offer-dialog';
const navigation = [
  { href: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { href: '/optimize', label: 'Optimize Video', icon: WandSparkles },
  { href: '/check', label: 'Quality Checker', icon: ScanSearch },
  { href: '/history', label: 'Video History', icon: History },
  { href: '/analytics', label: 'Analytics', icon: ChartNoAxesColumnIncreasing },
  { href: '/packs', label: 'Forge Quality Packs', icon: Package },
  { href: '/subscription', label: 'Subscription', icon: ShieldCheck },
  { href: '/settings', label: 'Settings', icon: Settings },
];
export function Shell({
  children,
  firstMonthOfferEnabled,
  firstMonthOfferEndsAt = null,
}: {
  children: React.ReactNode;
  firstMonthOfferEnabled: boolean;
  firstMonthOfferEndsAt?: string | null;
}) {
  const path = usePathname();
  const inPacks = path === '/packs' || path.startsWith('/packs/');
  // A new document applies the packs-only PayPal content security policy.
  const navigate =
    (href: string): LinkProps['onNavigate'] =>
    (event) => {
      if (inPacks === (href === '/packs' || href.startsWith('/packs/'))) return;
      event.preventDefault();
      window.location.assign(href);
    };
  const [session, setSession] = useState<Session | null>(null);
  const email = session?.user.email;
  const [isAdmin, setIsAdmin] = useState(false);
  const [open, setOpen] = useState(false);
  const [marketingMenuOpen, setMarketingMenuOpen] = useState(false);
  const sidebar = useRef<HTMLElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const mobile = window.matchMedia('(max-width: 760px)');
    if (!mobile.matches) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const previousFocus = document.activeElement as HTMLElement | null;
    const focusable = () =>
      [
        menuButton.current,
        ...Array.from(
          sidebar.current?.querySelectorAll<HTMLElement>(
            'a[href], button, summary',
          ) || [],
        ),
      ].filter(
        (element): element is HTMLElement =>
          !!element && element.getClientRects().length > 0,
      );
    let disposed = false;
    const focusFrame = requestAnimationFrame(() => {
      const animations = sidebar.current?.getAnimations() || [];
      void Promise.all(
        animations.map((animation) => animation.finished.catch(() => {})),
      ).then(() => {
        if (!disposed) focusable()[1]?.focus();
      });
    });
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
      if (event.key !== 'Tab') return;
      const elements = focusable();
      const first = elements[0];
      const last = elements.at(-1);
      const current = document.activeElement;
      if (
        event.shiftKey &&
        (current === first || !elements.includes(current as HTMLElement))
      ) {
        event.preventDefault();
        last?.focus();
      } else if (
        !event.shiftKey &&
        (current === last || !elements.includes(current as HTMLElement))
      ) {
        event.preventDefault();
        first?.focus();
      }
    };
    const resize = () => {
      if (!mobile.matches) setOpen(false);
    };
    document.addEventListener('keydown', keydown);
    mobile.addEventListener('change', resize);
    return () => {
      disposed = true;
      cancelAnimationFrame(focusFrame);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', keydown);
      mobile.removeEventListener('change', resize);
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open]);
  useEffect(() => {
    const auth = authClient();
    if (!auth) return;
    let disposed = false;
    let version = 0;
    const syncedOptIn = new Set<string>();
    async function syncSession(session: Session | null) {
      if (disposed) return;
      const current = ++version;
      setSession(session);
      if (!session?.access_token) {
        setIsAdmin(false);
        return;
      }
      const userId = session.user.id;
      const wantsMetadataOptIn =
        session.user.user_metadata?.marketing_opt_in === true &&
        !session.user.user_metadata?.marketing_opt_in_synced;
      let wantsStorageOptIn = false;
      try {
        wantsStorageOptIn =
          sessionStorage.getItem('forged-signup-marketing-optin') === '1';
      } catch {}
      if (
        userId &&
        session.user.email_confirmed_at &&
        (wantsMetadataOptIn || wantsStorageOptIn) &&
        !syncedOptIn.has(userId)
      ) {
        syncedOptIn.add(userId);
        try {
          sessionStorage.removeItem('forged-signup-marketing-optin');
        } catch {}
        void fetch('/api/account/marketing', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ optedIn: true }),
        })
          .then(async (res) => {
            if (res.ok && wantsMetadataOptIn) {
              await auth?.auth.updateUser({
                data: {
                  marketing_opt_in: false,
                  marketing_opt_in_synced: true,
                },
              });
            }
          })
          .catch(() => {});
      }
      try {
        const res = await fetch('/api/admin/access', {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: 'no-store',
        });
        const body = res.ok ? await res.json() : { eligible: false };
        if (!disposed && current === version)
          setIsAdmin(Boolean(body.eligible));
      } catch {
        if (!disposed && current === version) setIsAdmin(false);
      }
    }
    void auth.auth.getSession().then(({ data }) => syncSession(data.session));
    const { data } = auth.auth.onAuthStateChange((_event, session) => {
      void syncSession(session);
    });
    return () => {
      disposed = true;
      data.subscription.unsubscribe();
    };
  }, []);
  const firstMonthOffer =
    firstMonthOfferEnabled &&
    !open &&
    session?.user.id &&
    (path === '/' || path === '/dashboard' || path === '/optimize') ? (
      <FirstMonthOfferDialog
        key={session.user.id}
        userId={session.user.id}
        accessToken={session.access_token}
        endsAt={firstMonthOfferEndsAt}
      />
    ) : null;
  useEffect(() => {
    if (!marketingMenuOpen) return;
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMarketingMenuOpen(false);
    };
    const mobile = window.matchMedia('(max-width: 900px)');
    const resize = () => {
      if (!mobile.matches) setMarketingMenuOpen(false);
    };
    document.addEventListener('keydown', keydown);
    mobile.addEventListener('change', resize);
    return () => {
      document.removeEventListener('keydown', keydown);
      mobile.removeEventListener('change', resize);
    };
  }, [marketingMenuOpen]);
  if (path === '/' || path === '/faq') {
    return (
      <div className="marketing-shell">
        <header className="marketing-header">
          <Link
            href="/"
            className="marketing-brand"
            aria-label="Forge Quality home"
            onClick={() => setMarketingMenuOpen(false)}
          >
            <BrandLogo />
            <span>FORGE QUALITY</span>
          </Link>
          <nav
            id="marketing-navigation"
            aria-label="Homepage navigation"
            className={marketingMenuOpen ? 'is-open' : undefined}
          >
            <Link
              href="/subscription"
              onClick={() => setMarketingMenuOpen(false)}
            >
              Subscription
            </Link>
            <Link href="/#workflow" onClick={() => setMarketingMenuOpen(false)}>
              How It Works
            </Link>
            <Link href="/check" onClick={() => setMarketingMenuOpen(false)}>
              Quality Checker
            </Link>
            <Link
              href="/packs"
              onNavigate={navigate('/packs')}
              onClick={() => setMarketingMenuOpen(false)}
            >
              Forge Quality Packs
            </Link>
            <Link
              href="/faq"
              aria-current={path === '/faq' ? 'page' : undefined}
              onClick={() => setMarketingMenuOpen(false)}
            >
              FAQ
            </Link>
            <Link
              href={email ? '/dashboard' : '/login'}
              onClick={() => setMarketingMenuOpen(false)}
            >
              {email ? 'My Workspace' : 'Sign In'}
            </Link>
          </nav>
          <Button asChild>
            <Link href="/optimize" onClick={() => setMarketingMenuOpen(false)}>
              Get started <ArrowUpRight size={14} />
            </Link>
          </Button>
          <button
            type="button"
            className="marketing-menu-toggle"
            aria-label={marketingMenuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={marketingMenuOpen}
            aria-controls="marketing-navigation"
            onClick={() => setMarketingMenuOpen((current) => !current)}
          >
            {marketingMenuOpen ? <X size={19} /> : <Menu size={19} />}
          </button>
        </header>
        <main>{children}</main>
        {firstMonthOffer}
        <footer className="marketing-footer">
          <span className="footer-brand">
            <BrandLogo />© {new Date().getFullYear()} Forged Studio
          </span>
          <span>
            <a
              href={DISCORD_INVITE_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              Discord
            </a>
            <span className="footer-dot">·</span>
            <Link href="/faq">FAQ</Link>
            <span className="footer-dot">·</span>
            <Link href="/settings">Privacy & storage</Link>
          </span>
        </footer>
      </div>
    );
  }
  return (
    <div className="app-shell">
      {firstMonthOffer}
      {open && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="Close navigation menu"
          tabIndex={-1}
          onClick={() => setOpen(false)}
        />
      )}
      <aside
        ref={sidebar}
        id="workspace-navigation"
        className={`sidebar ${open ? 'is-open' : ''}`}
      >
        <Link
          href="/"
          className="brand"
          onNavigate={navigate('/')}
          onClick={() => setOpen(false)}
        >
          <BrandLogo />
        </Link>
        <details className="workspace-menu" key={path}>
          <summary className="workspace">
            <span className="workspace-avatar">
              {email?.[0].toUpperCase() || 'F'}
            </span>
            <span className="workspace-name">
              Personal workspace
              <small>
                {email ? 'Account & membership' : 'Sign in to your account'}
              </small>
            </span>
            <ChevronRight size={14} />
          </summary>
          <div className="workspace-dropdown">
            {email && <p className="workspace-menu-email">{email}</p>}
            <Link
              href="/dashboard"
              onNavigate={navigate('/dashboard')}
              onClick={() => setOpen(false)}
            >
              <LayoutDashboard size={16} /> Workspace overview
            </Link>
            <Link
              href="/subscription"
              onNavigate={navigate('/subscription')}
              onClick={() => setOpen(false)}
            >
              <ShieldCheck size={16} /> Plan & billing
            </Link>
            <Link
              href="/settings"
              onNavigate={navigate('/settings')}
              onClick={() => setOpen(false)}
            >
              <Settings size={16} /> Account settings
            </Link>
            {email ? (
              <button
                type="button"
                onClick={async () => {
                  await authClient()?.auth.signOut();
                  window.location.href = '/';
                }}
              >
                <LogOut size={16} /> Sign out
              </button>
            ) : (
              <Link
                href="/login"
                onNavigate={navigate('/login')}
                onClick={() => setOpen(false)}
              >
                <ArrowUpRight size={16} /> Sign in
              </Link>
            )}
          </div>
        </details>
        <p className="nav-label">WORKSPACE</p>
        <nav aria-label="Main navigation">
          {navigation.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onNavigate={navigate(item.href)}
              onClick={() => setOpen(false)}
              aria-current={path === item.href ? 'page' : undefined}
              className={`nav-item ${path === item.href ? 'active' : ''}`}
            >
              <item.icon size={18} />
              {item.label}
              {item.href === '/optimize' && (
                <span className="nav-new">NEW</span>
              )}
            </Link>
          ))}
          {isAdmin && (
            <Link
              href="/admin"
              onNavigate={navigate('/admin')}
              onClick={() => setOpen(false)}
              aria-current={path === '/admin' ? 'page' : undefined}
              className={`nav-item ${path === '/admin' ? 'active' : ''}`}
            >
              <Users size={18} />
              Admin
            </Link>
          )}
          <a
            href={DISCORD_INVITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setOpen(false)}
            className="nav-item nav-item-discord"
          >
            <DiscordIcon size={18} />
            Discord Community
            <ArrowUpRight size={14} className="nav-external-icon" />
          </a>
        </nav>
        <div className="sidebar-bottom">
          <div className="privacy-card">
            <ShieldCheck size={21} />
            <strong>Your work. Kept private.</strong>
            <p>
              Secure uploads. Private downloads. Automatically deleted after 24
              hours.
            </p>
            <Link href="/settings" onNavigate={navigate('/settings')}>
              Privacy & storage <ArrowUpRight size={13} />
            </Link>
          </div>
          {email ? (
            <div className="account">
              <span className="account-avatar">{email[0].toUpperCase()}</span>
              <span className="account-email">
                {email}
                <small>Personal account</small>
              </span>
              <button
                className="icon-button"
                aria-label="Sign out"
                onClick={async () => {
                  await authClient()?.auth.signOut();
                  window.location.href = '/';
                }}
              >
                <LogOut size={17} />
              </button>
            </div>
          ) : (
            <Button asChild variant="secondary">
              <Link href="/login">
                Sign in to your workspace <ArrowUpRight size={15} />
              </Link>
            </Button>
          )}
        </div>
      </aside>
      <div className="main-wrap">
        <header className="topbar">
          <Link href="/" className="mobile-brand" aria-label="Forged home">
            <BrandLogo />
          </Link>
          <div className="breadcrumb">
            <button
              ref={menuButton}
              className="mobile-menu icon-button"
              aria-label={open ? 'Close menu' : 'Open menu'}
              aria-expanded={open}
              aria-controls="workspace-navigation"
              onClick={() => setOpen(!open)}
            >
              {open ? <X /> : <Menu />}
            </button>
            <span>Workspace</span>
            <ChevronRight size={13} />
            <strong>
              {navigation.find((n) => n.href === path)?.label ||
                (path === '/admin'
                  ? 'Admin'
                  : path === '/login'
                    ? 'Account'
                    : 'Welcome')}
            </strong>
          </div>
          <div className="topbar-right">
            <Link href="/optimize" className="top-link">
              Create something better <ArrowUpRight size={14} />
            </Link>
          </div>
        </header>
        <main>{children}</main>
        <footer>
          <span className="footer-brand">
            <BrandLogo />© {new Date().getFullYear()} Forged Studio
          </span>
          <span>
            Made for the final export.<span className="footer-dot">·</span>
            <a
              href={DISCORD_INVITE_URL}
              target="_blank"
              rel="noopener noreferrer"
            >
              Discord
            </a>
            <span className="footer-dot">·</span>
            <Link href="/faq" onNavigate={navigate('/faq')}>
              FAQ
            </Link>
            <span className="footer-dot">·</span>
            <Link href="/settings">Privacy</Link>
          </span>
        </footer>
      </div>
    </div>
  );
}
