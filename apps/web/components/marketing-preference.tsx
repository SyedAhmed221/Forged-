'use client';

import { useEffect, useState } from 'react';
import { api } from '../lib/client';
import { Button } from './ui/button';

export function MarketingPreference() {
  const [optedIn, setOptedIn] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    void api<{ optedIn: boolean }>('/api/account/marketing', {
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) setOptedIn(result.optedIn);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setMessage('Sign in or refresh to manage email preferences.');
      });
    return () => controller.abort();
  }, []);

  async function update() {
    if (optedIn === undefined || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await api<{ optedIn: boolean }>('/api/account/marketing', {
        method: 'POST',
        body: JSON.stringify({ optedIn: !optedIn }),
      });
      setOptedIn(result.optedIn);
      setMessage(
        result.optedIn
          ? 'You’re subscribed to offer emails.'
          : 'You’re unsubscribed from offer emails.',
      );
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="setting-row">
      <div>
        <strong>Offer emails</strong>
        <p>Get occasional Forged promotions by email. Unsubscribe anytime.</p>
        {message && <p role="status">{message}</p>}
      </div>
      <Button
        variant="secondary"
        disabled={optedIn === undefined || busy}
        onClick={() => void update()}
      >
        {optedIn ? 'Unsubscribe' : 'Subscribe to offers'}
      </Button>
    </div>
  );
}
