'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { ArrowUpRight, X } from 'lucide-react';
import {
  firstMonthPrice,
  premiumPlans,
} from '../../../packages/shared/src/plans';

export function FirstMonthOfferDialog({
  userId,
  accessToken,
}: {
  userId: string;
  accessToken: string;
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
      <h2 id="premium-dialog-title">
        Your first month of Premium is half price
      </h2>
      <p id="premium-dialog-price">
        <strong>£{(firstMonthPrice / 100).toFixed(2)}</strong> for your first
        month, then £{premiumPlans.monthly.amount / 100}/month until cancelled.
      </p>
      <div className="premium-offer-actions">
        <Link
          className="premium-announcement-link"
          href="/subscription#monthly-plan"
          onClick={dismiss}
        >
          Get half-price Premium <ArrowUpRight size={17} aria-hidden="true" />
        </Link>
        <button type="button" className="premium-offer-later" onClick={dismiss}>
          Not now
        </button>
      </div>
    </dialog>
  );
}
