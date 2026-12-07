import { it, expect } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  TikQuick,
  ProviderError,
} from '../services/worker/src/providers/tikquick';
async function attempt(fail: 'authentication' | 'completion' | 'transient') {
  const dir = await mkdtemp(join(tmpdir(), 'forged-failure-'));
  const path = join(dir, 'source');
  await writeFile(path, 'video');
  let chunks = 0,
    completions = 0,
    begun = false;
  const fetcher = (async (input: URL | RequestInfo) => {
    const u = new URL(String(input));
    if (u.pathname.endsWith('genotu'))
      return Response.json({
        token: 'secret',
        user_id: 'user',
        expires_at: '2099-01-01 00:00:00',
      });
    if (u.pathname.endsWith('/init'))
      return Response.json({ job_id: 'id', job_otu: 'secret' });
    if (u.pathname.endsWith('/chunk')) {
      chunks++;
      return new Response('', {
        status:
          fail === 'authentication' ? 403 : fail === 'transient' ? 503 : 200,
      });
    }
    completions++;
    throw new Error(
      'Connection closed after the provider may have consumed the token',
    );
  }) as typeof fetch;
  try {
    await expect(
      new TikQuick({ key: 'test', fetch: fetcher, retryBaseMs: 0 }).standard(
        { path, filename: 'video.mp4', size: 5 },
        {
          signal: new AbortController().signal,
          progress: async () => {},
          beforeComplete: async () => {
            begun = true;
          },
        },
      ),
    ).rejects.toThrow();
    return { chunks, completions, begun };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
it('does not retry a permanent authentication failure', async () => {
  expect(await attempt('authentication')).toEqual({
    chunks: 1,
    completions: 0,
    begun: false,
  });
});
it('limits transient chunk errors to five attempts', async () => {
  expect(await attempt('transient')).toEqual({
    chunks: 5,
    completions: 0,
    begun: false,
  });
});
it('never retries an ambiguous completion request', async () => {
  expect(await attempt('completion')).toEqual({
    chunks: 1,
    completions: 1,
    begun: true,
  });
});

it('retries transient failures during provider init', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forged-init-retry-'));
  const path = join(dir, 'source');
  await writeFile(path, 'video');
  let initCalls = 0;
  const fetcher = (async (input: URL | RequestInfo) => {
    const u = new URL(String(input));
    if (u.pathname.endsWith('genotu'))
      return Response.json({
        token: 'secret',
        user_id: 'user',
        expires_at: '2099-01-01 00:00:00',
      });
    if (u.pathname.endsWith('/init')) {
      initCalls++;
      if (initCalls < 3) return new Response('', { status: 503 });
      return Response.json({ job_id: 'id', job_otu: 'secret' });
    }
    if (u.pathname.endsWith('/chunk')) return new Response('ok');
    return new Response(new Uint8Array([0, 0, 0, 24]), {
      headers: { 'content-type': 'video/mp4' },
    });
  }) as typeof fetch;
  try {
    const res = await new TikQuick({
      key: 'test',
      fetch: fetcher,
      retryBaseMs: 0,
    }).standard(
      { path, filename: 'video.mp4', size: 5 },
      {
        signal: new AbortController().signal,
        progress: async () => {},
        beforeComplete: async () => {},
      },
    );
    expect(res.ok).toBe(true);
    expect(initCalls).toBe(3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('converts malformed provider init payloads into ProviderError', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forged-init-bad-'));
  const path = join(dir, 'source');
  await writeFile(path, 'video');
  const fetcher = (async (input: URL | RequestInfo) => {
    const u = new URL(String(input));
    if (u.pathname.endsWith('genotu'))
      return Response.json({
        token: 'secret',
        user_id: 'user',
        expires_at: '2099-01-01 00:00:00',
      });
    return Response.json({ error: 'unexpected' });
  }) as typeof fetch;
  try {
    await expect(
      new TikQuick({ key: 'test', fetch: fetcher, retryBaseMs: 0 }).standard(
        { path, filename: 'video.mp4', size: 5 },
        {
          signal: new AbortController().signal,
          progress: async () => {},
          beforeComplete: async () => {},
        },
      ),
    ).rejects.toBeInstanceOf(ProviderError);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
