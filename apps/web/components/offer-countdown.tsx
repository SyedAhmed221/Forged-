'use client';

import { useEffect, useState } from 'react';

type Remaining = {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  expired: boolean;
};

function getRemaining(targetMs: number, nowMs: number): Remaining {
  const diff = Math.max(0, targetMs - nowMs);
  if (diff <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, expired: true };
  }
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86_400);
  const hours = Math.floor((totalSeconds % 86_400) / 3_600);
  const minutes = Math.floor((totalSeconds % 3_600) / 60);
  const seconds = totalSeconds % 60;
  return { days, hours, minutes, seconds, expired: false };
}

function pad2(value: number) {
  return String(value).padStart(2, '0');
}

export function OfferCountdown({
  endsAt,
  compact = false,
}: {
  endsAt: string;
  compact?: boolean;
}) {
  const targetMs = Date.parse(endsAt);
  const [remaining, setRemaining] = useState<Remaining | null>(null);

  useEffect(() => {
    if (!Number.isFinite(targetMs)) return;
    const tick = () => setRemaining(getRemaining(targetMs, Date.now()));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [targetMs]);

  if (!Number.isFinite(targetMs)) return null;
  if (remaining?.expired) {
    return (
      <span className="offer-countdown-ended" role="status">
        Offer ended
      </span>
    );
  }

  if (compact) {
    return (
      <span
        className="offer-countdown-compact"
        aria-label="Limited offer time remaining"
      >
        <span className="offer-live-dot" aria-hidden="true" />
        <span>
          Ends in{' '}
          {remaining
            ? `${remaining.days}d ${pad2(remaining.hours)}h ${pad2(remaining.minutes)}m ${pad2(remaining.seconds)}s`
            : '—'}
        </span>
      </span>
    );
  }

  const units = [
    { label: 'DAYS', value: remaining ? pad2(remaining.days) : '--' },
    { label: 'HRS', value: remaining ? pad2(remaining.hours) : '--' },
    { label: 'MIN', value: remaining ? pad2(remaining.minutes) : '--' },
    { label: 'SEC', value: remaining ? pad2(remaining.seconds) : '--' },
  ];

  return (
    <div
      className="offer-countdown"
      role="timer"
      aria-label="50% off sale countdown"
    >
      <span className="offer-countdown-label">
        <span className="offer-live-dot" aria-hidden="true" />
        SALE ENDS IN
      </span>
      <div className="offer-countdown-grid">
        {units.map((unit, index) => (
          <div className="offer-countdown-group" key={unit.label}>
            <div className="offer-countdown-cell">
              <strong>{unit.value}</strong>
              <span>{unit.label}</span>
            </div>
            {index < units.length - 1 && (
              <span className="offer-countdown-sep" aria-hidden="true">
                :
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
