'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { ArrowUpRight, X } from 'lucide-react';
import {
  firstMonthPercentOff,
  firstMonthPrice,
  premiumPlans,
} from '../../../packages/shared/src/plans';
import { OfferCountdown } from './offer-countdown';

export function FirstMonthOfferDialog({
  userId,
  accessToken,
  endsAt = null,
}: {
  userId: string;
  accessToken: string;
  endsAt?: string | null;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const dismissed = useRef(false);
  const storageKey = `forged:first-month-offer:v1:${userId}`;

  useEffect(() => {
    if (dismissed.current) return;
    try {
      if (localStorage.getItem(storageKey)) return;
    } catch {
      // The popup can still be dismissed for this visit.
    }
    const element = dialog.current;
    if (!element || typeof element.showModal !== 'function') return;

    const controller = new AbortController();
    async function checkOffer() {
      try {
        const response = await fetch('/api/billing', {
          headers: { Authorization: `Bearer ${accessToken}` },
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!response.ok) return;
        const account = await response.json();
        if (
          account.tier === 'free' &&
          account.first_month_offer === true &&
          !controller.signal.aborted &&
          !dismissed.current &&
          element?.isConnected &&
          !element.open
        ) {
          element.showModal();
        }
      } catch {
        // Keep the workspace usable if eligibility cannot be checked.
      }
    }
    void checkOffer();
    return () => controller.abort();
  }, [accessToken, storageKey]);

  function dismiss() {
    dismissed.current = true;
    try {
      localStorage.setItem(storageKey, '1');
    } catch {
      // Some browser modes block storage.
    }
    dialog.current?.close();
  }

  return (
    <dialog
      ref={dialog}
      className="premium-offer-dialog"
      aria-labelledby="premium-dialog-title"
      aria-describedby="premium-dialog-price"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
    >
      <button
        type="button"
        className="premium-offer-close"
        aria-label="Dismiss Premium offer"
        onClick={dismiss}
      >
        <X size={21} aria-hidden="true" />
      </button>
      <span className="premium-announcement-kicker">
        <span className="offer-live-dot" aria-hidden="true" />
        LIMITED-TIME SALE · {firstMonthPercentOff}% OFF
      </span>
      <h2 id="premium-dialog-title">
        Your first month of Premium is half price
      </h2>
      <p id="premium-dialog-price">
        Unlock 4K, 120 FPS, 400 MB uploads and unlimited passes for{' '}
        <strong>£{(firstMonthPrice / 100).toFixed(2)}</strong>{' '}
        <span className="premium-strike">
          £{premiumPlans.monthly.amount / 100}
        </span>{' '}
        your first month, then £{premiumPlans.monthly.amount / 100}/month until
        cancelled.
      </p>
      {endsAt && (
        <div className="premium-dialog-timer">
          <OfferCountdown endsAt={endsAt} compact />
        </div>
      )}
      <div className="premium-offer-actions">
        <Link
          className="premium-announcement-link"
          href="/subscription#monthly-plan"
          onClick={dismiss}
        >
          Claim {firstMonthPercentOff}% off{' '}
          <ArrowUpRight size={17} aria-hidden="true" />
        </Link>
        <button type="button" className="premium-offer-later" onClick={dismiss}>
          Not now
        </button>
      </div>
    </dialog>
  );
}
