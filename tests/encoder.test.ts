import { it, expect } from 'vitest';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  TikQuick,
  encoderOutputId,
  sseEvents,
} from '../services/worker/src/providers/tikquick';
const uuid = '12345678-1234-1234-1234-123456789abc';
const encoded = Buffer.from(
  `https://vapi.tikqcapi.site/out/${uuid}.mp4`,
).toString('base64');
it('parses split SSE frames, CRLF, malformed messages and rendering percentages', async () => {
  const parts = [
    'data: nope\r\n\r\ndata: {"event":"rende',
    'ring","percent":42}\r',
    '\n\r\ndata: {"event":"done"}\n\n',
  ];
  const stream = new ReadableStream({
    start(c) {
      parts.forEach((p) => c.enqueue(new TextEncoder().encode(p)));
      c.close();
    },
  });
  const events = [];
  for await (const e of sseEvents(stream)) events.push(e);
  expect(events).toEqual([
    { event: 'rendering', percent: 42 },
    { event: 'done' },
  ]);
});
it('strictly validates decoded encoder output origins and UUID paths', () => {
  expect(encoderOutputId(encoded)).toBe(uuid);
  for (const u of [
    `http://encoder.tikquick.online/out/${uuid}.mp4`,
    `https://evil.test/out/${uuid}.mp4`,
    `https://encoder.tikquick.online/out/${uuid}.mp4?next=evil`,
    `https://u:p@encoder.tikquick.online/out/${uuid}.mp4`,
  ])
    expect(() => encoderOutputId(Buffer.from(u).toString('base64'))).toThrow();
});
it('uses 1-based encoder chunks, reconnects SSE, then initializes placeholders and completes with GET', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forged-encoder-'));
  const path = join(dir, 'in.mp4');
  await writeFile(path, 'video');
  let connections = 0;
  const calls: string[] = [];
  const fake = (async (input: URL | RequestInfo, init?: RequestInit) => {
    const u = new URL(String(input));
    calls.push(`${init?.method} ${u.pathname}`);
    if (u.pathname === '/loadz')
      return Response.json({
        load: u.hostname === 'vapi.tikqcapi.site' ? '10.0' : '50.0',
      });
    if (u.pathname.endsWith('genenc'))
      return Response.json({
        token: 'enc',
        encoder_server: 'https://vapi.tikqcapi.site',
      });
    if (u.pathname === '/api/make')
      return Response.json({ jobid: 'job', jobtoken: 'secret' });
    if (u.pathname === '/api/upload/1') return Response.json({ status: 'ok' });
    if (u.pathname.endsWith('/finish'))
      return Response.json({ sse: '/api/progress/job' });
    if (u.pathname.startsWith('/api/progress')) {
      connections++;
      return new Response(
        connections === 1
          ? 'data: {"event":"queued"}\n\n'
          : `data: {"event":"done","output_url_base64":"${encoded}"}\n\n`,
      );
    }
    if (u.pathname.endsWith('genotu'))
      return Response.json({
        token: 'ps',
        user_id: 'u',
        expires_at: '2099-01-01 00:00:00',
      });
    if (u.pathname.endsWith('/init')) {
      expect(JSON.parse(String(init?.body))).toEqual({
        filename: `${uuid}.mp4`,
        total_size: 1,
        total_chunks: 1,
      });
      return Response.json({ job_id: 'ps', job_otu: 'secret' });
    }
    expect(init?.method).toBe('GET');
    expect(u.searchParams.get('enc_id')).toBe(uuid);
    expect(u.searchParams.get('enc_serve')).toBeNull();
    return new Response('binary');
  }) as typeof fetch;
  try {
    const r = await new TikQuick({
      key: 'test',
      fetch: fake,
      retryBaseMs: 1,
    }).encoded(
      { path, filename: 'in.mp4', size: 5 },
      {
        signal: new AbortController().signal,
        progress: async () => {},
        beforeComplete: async () => {},
      },
    );
    expect(await r.text()).toBe('binary');
    expect(connections).toBe(2);
    expect(calls).not.toContain('POST /api/upload/0');
    expect(calls).not.toContain('POST /api/upload/chunk');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('mints a vapi2 token via encoderserver=vapi2 and sends enc_serve=vapi2 on PS complete when vapi2 has lower /loadz', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forged-encoder-loadz-'));
  const path = join(dir, 'in.mp4');
  await writeFile(path, 'video');
  const encodedVapi2 = Buffer.from(
    `https://vapi2.tikqcapi.site/out/${uuid}.mp4`,
  ).toString('base64');
  const genencServers: (string | null)[] = [];
  const encoderHosts: string[] = [];
  let completeEncServe: string | null = null;
  let selectedOrigin: string | undefined;
  let timings:
    | import('../services/worker/src/providers/tikquick').ProviderTimings
    | undefined;
  const fake = (async (input: URL | RequestInfo) => {
    const u = new URL(String(input));
    if (u.pathname === '/loadz')
      return Response.json({
        load: u.hostname === 'vapi2.tikqcapi.site' ? '12.0' : '91.0',
      });
    if (u.pathname.endsWith('genenc')) {
      const requested = u.searchParams.get('encoderserver');
      genencServers.push(requested);
      if (requested === 'vapi2')
        return Response.json({
          token: 'enc-vapi2',
          encoder_server: 'https://vapi2.tikqcapi.site',
        });
      return Response.json({
        token: 'enc-vapi',
        encoder_server: 'https://vapi.tikqcapi.site',
      });
    }
    if (u.pathname === '/api/make') {
      encoderHosts.push(u.hostname);
      expect(u.searchParams.get('token')).toBe('enc-vapi2');
      return Response.json({ jobid: 'job2', jobtoken: 'secret2' });
    }
    if (u.pathname === '/api/upload/1') {
      encoderHosts.push(u.hostname);
      return Response.json({ status: 'ok' });
    }
    if (u.pathname.endsWith('/finish')) {
      encoderHosts.push(u.hostname);
      return Response.json({ sse: '/api/progress/job2' });
    }
    if (u.pathname.startsWith('/api/progress/')) {
      encoderHosts.push(u.hostname);
      return new Response(
        `data: {"event":"done","output_url_base64":"${encodedVapi2}"}\n\n`,
      );
    }
    if (u.pathname.endsWith('genotu'))
      return Response.json({
        token: 'ps',
        user_id: 'u',
        expires_at: '2099-01-01 00:00:00',
      });
    if (u.pathname.endsWith('/init'))
      return Response.json({ job_id: 'ps', job_otu: 'secret' });
    completeEncServe = u.searchParams.get('enc_serve');
    expect(u.searchParams.get('enc_id')).toBe(uuid);
    return new Response('binary');
  }) as typeof fetch;
  try {
    const r = await new TikQuick({
      key: 'test',
      fetch: fake,
      retryBaseMs: 0,
    }).encoded(
      { path, filename: 'in.mp4', size: 5 },
      {
        signal: new AbortController().signal,
        progress: async () => {},
        beforeComplete: async () => {},
        onEncoderSelected: (origin) => {
          selectedOrigin = origin;
        },
        onTimings: (value) => {
          timings = value;
        },
      },
    );
    expect(await r.text()).toBe('binary');
    expect(genencServers).toEqual(['vapi2']);
    expect(selectedOrigin).toBe('https://vapi2.tikqcapi.site');
    expect(timings).toMatchObject({
      encoder_server: 'https://vapi2.tikqcapi.site',
      encoder_init_ms: expect.any(Number),
      encoder_upload_ms: expect.any(Number),
      encoder_render_ms: expect.any(Number),
      ps_init_ms: expect.any(Number),
      ps_complete_wait_ms: expect.any(Number),
    });
    expect(completeEncServe).toBe('vapi2');
    expect(encoderHosts).toEqual([
      'vapi2.tikqcapi.site',
      'vapi2.tikqcapi.site',
      'vapi2.tikqcapi.site',
      'vapi2.tikqcapi.site',
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('re-mints a vapi token and omits enc_serve if vapi2 fails /api/make with 503', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forged-encoder-fallback-'));
  const path = join(dir, 'in.mp4');
  await writeFile(path, 'video');
  const genencServers: (string | null)[] = [];
  const makeCalls: Array<{ host: string; token: string | null }> = [];
  let completeEncServe: string | null = 'unset';
  const fake = (async (input: URL | RequestInfo) => {
    const u = new URL(String(input));
    if (u.pathname === '/loadz')
      return Response.json({
        load: u.hostname === 'vapi2.tikqcapi.site' ? '5.0' : '40.0',
      });
    if (u.pathname.endsWith('genenc')) {
      const requested = u.searchParams.get('encoderserver');
      genencServers.push(requested);
      if (requested === 'vapi2')
        return Response.json({
          token: 'enc-vapi2',
          encoder_server: 'https://vapi2.tikqcapi.site',
        });
      return Response.json({
        token: 'enc-vapi',
        encoder_server: 'https://vapi.tikqcapi.site',
      });
    }
    if (u.pathname === '/api/make') {
      makeCalls.push({ host: u.hostname, token: u.searchParams.get('token') });
      if (u.hostname === 'vapi2.tikqcapi.site')
        return new Response('', { status: 503 });
      return Response.json({ jobid: 'job1', jobtoken: 'secret1' });
    }
    if (u.pathname === '/api/upload/1') return Response.json({ status: 'ok' });
    if (u.pathname.endsWith('/finish'))
      return Response.json({ sse: '/api/progress/job1' });
    if (u.pathname.startsWith('/api/progress/'))
      return new Response(
        `data: {"event":"done","output_url_base64":"${encoded}"}\n\n`,
      );
    if (u.pathname.endsWith('genotu'))
      return Response.json({
        token: 'ps',
        user_id: 'u',
        expires_at: '2099-01-01 00:00:00',
      });
    if (u.pathname.endsWith('/init'))
      return Response.json({ job_id: 'ps', job_otu: 'secret' });
    completeEncServe = u.searchParams.get('enc_serve');
    return new Response('binary');
  }) as typeof fetch;
  try {
    const r = await new TikQuick({
      key: 'test',
      fetch: fake,
      attempts: 1,
      retryBaseMs: 0,
    }).encoded(
      { path, filename: 'in.mp4', size: 5 },
      {
        signal: new AbortController().signal,
        progress: async () => {},
        beforeComplete: async () => {},
      },
    );
    expect(await r.text()).toBe('binary');
    expect(genencServers).toEqual(['vapi2', null]);
    expect(makeCalls).toEqual([
      { host: 'vapi2.tikqcapi.site', token: 'enc-vapi2' },
      { host: 'vapi.tikqcapi.site', token: 'enc-vapi' },
    ]);
    expect(completeEncServe).toBeNull();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('falls back from vapi to vapi2 with fresh vapi2 token and enc_serve=vapi2 when vapi returns 503', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forged-encoder-vapi-fallback-'));
  const path = join(dir, 'in.mp4');
  await writeFile(path, 'video');
  const encodedVapi2 = Buffer.from(
    `https://vapi2.tikqcapi.site/out/${uuid}.mp4`,
  ).toString('base64');
  const genencServers: (string | null)[] = [];
  const makeCalls: Array<{ host: string; token: string | null }> = [];
  let completeEncServe: string | null = null;
  const fake = (async (input: URL | RequestInfo) => {
    const u = new URL(String(input));
    if (u.pathname === '/loadz')
      return Response.json({
        load: u.hostname === 'vapi.tikqcapi.site' ? '5.0' : '40.0',
      });
    if (u.pathname.endsWith('genenc')) {
      const requested = u.searchParams.get('encoderserver');
      genencServers.push(requested);
      if (requested === 'vapi2')
        return Response.json({
          token: 'enc-vapi2',
          encoder_server: 'https://vapi2.tikqcapi.site',
        });
      return Response.json({
        token: 'enc-vapi',
        encoder_server: 'https://vapi.tikqcapi.site',
      });
    }
    if (u.pathname === '/api/make') {
      makeCalls.push({ host: u.hostname, token: u.searchParams.get('token') });
      if (u.hostname === 'vapi.tikqcapi.site')
        return new Response('', { status: 503 });
      return Response.json({ jobid: 'job2', jobtoken: 'secret2' });
    }
    if (u.pathname === '/api/upload/1') return Response.json({ status: 'ok' });
    if (u.pathname.endsWith('/finish'))
      return Response.json({ sse: '/api/progress/job2' });
    if (u.pathname.startsWith('/api/progress/'))
      return new Response(
        `data: {"event":"done","output_url_base64":"${encodedVapi2}"}\n\n`,
      );
    if (u.pathname.endsWith('genotu'))
      return Response.json({
        token: 'ps',
        user_id: 'u',
        expires_at: '2099-01-01 00:00:00',
      });
    if (u.pathname.endsWith('/init'))
      return Response.json({ job_id: 'ps', job_otu: 'secret' });
    completeEncServe = u.searchParams.get('enc_serve');
    return new Response('binary');
  }) as typeof fetch;
  try {
    const r = await new TikQuick({
      key: 'test',
      fetch: fake,
      attempts: 1,
      retryBaseMs: 0,
    }).encoded(
      { path, filename: 'in.mp4', size: 5 },
      {
        signal: new AbortController().signal,
        progress: async () => {},
        beforeComplete: async () => {},
      },
    );
    expect(await r.text()).toBe('binary');
    expect(genencServers).toEqual([null, 'vapi2']);
    expect(makeCalls).toEqual([
      { host: 'vapi.tikqcapi.site', token: 'enc-vapi' },
      { host: 'vapi2.tikqcapi.site', token: 'enc-vapi2' },
    ]);
    expect(completeEncServe).toBe('vapi2');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

it('falls back to default vapi if genenc rejects encoderserver=vapi2 with 400 or vapi2 returns 401', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'forged-encoder-401-fallback-'));
  const path = join(dir, 'in.mp4');
  await writeFile(path, 'video');
  const genencServers: (string | null)[] = [];
  const makeHosts: string[] = [];
  let completeEncServe: string | null = 'unset';
  const fake = (async (input: URL | RequestInfo) => {
    const u = new URL(String(input));
    if (u.pathname === '/loadz')
      return Response.json({
        load: u.hostname === 'vapi2.tikqcapi.site' ? '5.0' : '90.0',
      });
    if (u.pathname.endsWith('genenc')) {
      const requested = u.searchParams.get('encoderserver');
      genencServers.push(requested);
      if (requested === 'vapi2')
        return Response.json({
          token: 'enc-vapi2',
          encoder_server: 'https://vapi2.tikqcapi.site',
        });
      return Response.json({
        token: 'enc-vapi',
        encoder_server: 'https://vapi.tikqcapi.site',
      });
    }
    if (u.pathname === '/api/make') {
      makeHosts.push(u.hostname);
      if (u.hostname === 'vapi2.tikqcapi.site')
        return new Response('', { status: 401 });
      return Response.json({ jobid: 'job1', jobtoken: 'secret1' });
    }
    if (u.pathname === '/api/upload/1') return Response.json({ status: 'ok' });
    if (u.pathname.endsWith('/finish'))
      return Response.json({ sse: '/api/progress/job1' });
    if (u.pathname.startsWith('/api/progress/'))
      return new Response(
        `data: {"event":"done","output_url_base64":"${encoded}"}\n\n`,
      );
    if (u.pathname.endsWith('genotu'))
      return Response.json({
        token: 'ps',
        user_id: 'u',
        expires_at: '2099-01-01 00:00:00',
      });
    if (u.pathname.endsWith('/init'))
      return Response.json({ job_id: 'ps', job_otu: 'secret' });
    completeEncServe = u.searchParams.get('enc_serve');
    return new Response('binary');
  }) as typeof fetch;
  try {
    const r = await new TikQuick({
      key: 'test',
      fetch: fake,
      attempts: 1,
      retryBaseMs: 0,
    }).encoded(
      { path, filename: 'in.mp4', size: 5 },
      {
        signal: new AbortController().signal,
        progress: async () => {},
        beforeComplete: async () => {},
      },
    );
    expect(await r.text()).toBe('binary');
    expect(genencServers).toEqual(['vapi2', null]);
    expect(makeHosts).toEqual(['vapi2.tikqcapi.site', 'vapi.tikqcapi.site']);
    expect(completeEncServe).toBeNull();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
