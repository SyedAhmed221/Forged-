import { afterEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { POST } from '../apps/web/app/api/instant-patch/route';
import { POST as publishUpload } from '../apps/web/app/api/instant-patch/publish-upload/route';

const { ownJob, readRange, query } = vi.hoisted(() => ({
  ownJob: vi.fn(),
  readRange: vi.fn(),
  query: vi.fn(async () => ({ rows: [{ acquired: true }] })),
}));

vi.mock('../apps/web/lib/billing', () => ({
  entitlement: async () => ({
    bytes: 1_000_000,
    shortEdge: 1080,
    longEdge: 1920,
    fps: 60,
    daily: 10,
  }),
}));
vi.mock('../apps/web/lib/jobs', () => ({
  instantPatchStage: 'instant_patch_local',
  reserveVideo: async () => {},
}));
vi.mock('../apps/web/lib/mp4-prefix', () => ({
  maxPrefixBytes: 1_000_000,
  inspectMp4Prefix: () => ({ width: 720, height: 1280, fps: 30, duration: 2 }),
}));
vi.mock('../apps/web/lib/server', () => ({
  ownJob,
  endpoint:
    (handler: (request: Request, userId: string) => Promise<unknown>) =>
    (request: Request) =>
      handler(request, 'test-user'),
  transaction: (
    _userId: string,
    callback: (db: { query: typeof query }) => Promise<unknown>,
  ) => callback({ query }),
}));
vi.mock('../packages/shared/src/storage', () => ({
  presignUpload: async () => 'https://example.com/pending',
  readUploadRange: readRange,
  sealUpload: (
    _pending: string,
    _output: string,
    _size: number,
    verify: (etag: string) => Promise<void>,
  ) => verify('etag-fixture'),
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('accepts a matching instant result and refuses an altered result before marking it completed', async () => {
  const jobId = '53abe6ae-5e98-4f2a-9983-a2c8c27349a1';
  const header = Buffer.from([1, 2, 3]);
  const tail = Buffer.from([4]);
  ownJob.mockResolvedValue({
    status: 'uploading',
    provider_stage: 'instant_patch_local',
    pending_object_key: 'pending/test-user/test-job',
    output_size_bytes: 12,
    expires_at: new Date(Date.now() + 60_000),
    progress: {
      prefix_bytes: header.length,
      ghost_bytes: tail.length,
      boundary_sha256: createHash('sha256')
        .update(header)
        .update(tail)
        .digest('hex'),
    },
  });
  const complete = () =>
    publishUpload(
      new Request('https://example.com/api/instant-patch/publish-upload', {
        method: 'POST',
        body: JSON.stringify({ jobId, action: 'complete' }),
      }),
    );
  readRange
    .mockResolvedValueOnce(header)
    .mockResolvedValueOnce(Buffer.from([5]));
  await expect(complete()).rejects.toMatchObject({ code: 'PATCH_MISMATCH' });
  expect(query).not.toHaveBeenCalled();

  readRange.mockResolvedValueOnce(header).mockResolvedValueOnce(tail);
  await expect(complete()).resolves.toEqual({ url: null });
  expect(readRange).toHaveBeenCalledWith(
    'pending/test-user/test-job',
    11,
    11,
    'etag-fixture',
  );
  expect(query).toHaveBeenCalledWith(
    expect.stringContaining("status='completed'"),
    [jobId, `output/test-user/${jobId}.mp4`],
  );
});

it('gets a new token after a patch authentication failure and returns the patch', async () => {
  vi.stubEnv('TIKQUICK_API_KEY', 'test-key');
  const firstToken = 'a'.repeat(64);
  const secondToken = 'b'.repeat(64);
  let tickets = 0;
  const usedTokens: (string | null)[] = [];
  vi.stubGlobal('fetch', async (url: URL) => {
    if (url.pathname.endsWith('/genotu')) {
      tickets++;
      return Response.json({
        user_id: 'provider-user',
        token: tickets === 1 ? firstToken : secondToken,
      });
    }
    const token = url.searchParams.get('auth_token');
    usedTokens.push(token);
    if (token !== secondToken) return new Response(null, { status: 503 });
    return Response.json({
      patched_prefix_b64: 'AQID',
      patched_prefix_size: 3,
      client_prefix_size: 2,
      ghost_sample_hex: '04',
      ghost_offset: 11,
      final_size: 12,
    });
  });
  const request = new Request('https://example.com/api/instant-patch', {
    method: 'POST',
    headers: { 'X-Original-File-Size': '10' },
    body: new Uint8Array([1, 2]),
  });

  await expect(POST(request)).resolves.toEqual({
    fallback: false,
    jobId: expect.stringMatching(/^[a-f0-9-]{36}$/),
    prefix: 'AQID',
    ghost: '04',
    size: 12,
  });
  expect(usedTokens).toEqual([firstToken, secondToken]);
});

it('accepts large ghost tails over 131 KB (longer 60 fps videos)', async () => {
  vi.stubEnv('TIKQUICK_API_KEY', 'test-key');
  const ghostBytes = 190_000;
  const ghostHex = 'ab'.repeat(ghostBytes);
  const fileSize = 400_000;
  vi.stubGlobal('fetch', async (url: URL) => {
    if (url.pathname.endsWith('/genotu')) {
      return Response.json({
        user_id: 'provider-user',
        token: 'c'.repeat(64),
      });
    }
    return Response.json({
      patched_prefix_b64: 'AQID',
      patched_prefix_size: 3,
      client_prefix_size: 2,
      ghost_sample_hex: ghostHex,
      ghost_offset: fileSize + 1,
      final_size: fileSize + 1 + ghostBytes,
    });
  });
  const request = new Request('https://example.com/api/instant-patch', {
    method: 'POST',
    headers: { 'X-Original-File-Size': String(fileSize) },
    body: new Uint8Array([1, 2]),
  });

  await expect(POST(request)).resolves.toEqual({
    fallback: false,
    jobId: expect.stringMatching(/^[a-f0-9-]{36}$/),
    prefix: 'AQID',
    ghost: ghostHex,
    size: fileSize + 1 + ghostBytes,
  });
});
