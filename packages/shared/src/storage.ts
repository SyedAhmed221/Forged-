import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Upload } from '@aws-sdk/lib-storage';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createWriteStream } from 'node:fs';
import { AppError } from './index';
let client: S3Client;
export function storage() {
  return (client ??= new S3Client({
    region: 'auto',
    endpoint: process.env.R2_ENDPOINT,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
    },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  }));
}
export function bucket() {
  if (!process.env.R2_BUCKET_NAME)
    throw new AppError(
      'CONFIGURATION_REQUIRED',
      'Storage has not been configured.',
      503,
    );
  return process.env.R2_BUCKET_NAME;
}
export async function presignUpload(key: string, size: number) {
  return getSignedUrl(
    storage(),
    new PutObjectCommand({
      Bucket: bucket(),
      Key: key,
      ContentType: 'application/octet-stream',
      ContentLength: size,
    }),
    { expiresIn: 600 },
  );
}
export async function head(key: string) {
  return storage().send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
}
export async function sealUpload(
  pending: string,
  sealed: string,
  size: number,
  verify?: (etag: string) => Promise<void>,
) {
  const object = await head(pending);
  if (object.ContentLength !== size)
    throw new AppError('SIZE_MISMATCH', 'Uploaded file size does not match.');
  if (verify) {
    if (!object.ETag)
      throw new AppError('OBJECT_MISSING', 'Could not verify the upload.', 502);
    await verify(object.ETag);
  }
  await storage().send(
    new CopyObjectCommand({
      Bucket: bucket(),
      Key: sealed,
      CopySource: encodeURIComponent(`${bucket()}/${pending}`).replace(
        /%2F/g,
        '/',
      ),
      CopySourceIfMatch: object.ETag,
    }),
  );
  const frozen = await head(sealed);
  if (frozen.ContentLength !== size)
    throw new AppError('SIZE_MISMATCH', 'Stored file size does not match.');
  await remove(pending);
}
export async function readUploadRange(
  key: string,
  start: number,
  end: number,
  etag: string,
) {
  const response = await storage().send(
    new GetObjectCommand({
      Bucket: bucket(),
      Key: key,
      Range: `bytes=${start}-${end}`,
      IfMatch: etag,
    }),
  );
  if (response.ContentLength !== end - start + 1 || !response.Body) {
    (response.Body as Readable | undefined)?.destroy();
    throw new AppError('SIZE_MISMATCH', 'Could not verify the patched file.');
  }
  return response.Body.transformToByteArray();
}
export async function remove(key: string) {
  await storage().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
}
export async function downloadUrl(key: string, filename: string) {
  const stem = filename.replace(/\.(mp4|mov)$/i, '');
  const outputName = `${stem}_ForgedQuality.mp4`;
  const encodedName = encodeURIComponent(outputName).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return getSignedUrl(
    storage(),
    new GetObjectCommand({
      Bucket: bucket(),
      Key: key,
      ResponseContentDisposition: `attachment; filename="optimized_ForgedQuality.mp4"; filename*=UTF-8''${encodedName}`,
    }),
    { expiresIn: 60 },
  );
}
export async function toFile(key: string, path: string, signal: AbortSignal) {
  const r = await storage().send(
    new GetObjectCommand({ Bucket: bucket(), Key: key }),
    { abortSignal: signal },
  );
  if (!r.Body)
    throw new AppError('OBJECT_MISSING', 'Stored file is missing', 502);
  await pipeline(
    r.Body as Readable,
    createWriteStream(path, { highWaterMark: 1024 * 1024 }),
    { signal },
  );
}
export async function storeOutput(
  response: Response,
  key: string,
  signal: AbortSignal,
  progress: (bytes: number) => Promise<void>,
  writeLocal?: (chunk: Buffer) => Promise<void>,
) {
  if (!response.body)
    throw new AppError(
      'EMPTY_OUTPUT',
      'Provider returned an empty result',
      502,
    );
  let bytes = 0,
    last = 0;
  const max = Number(process.env.MAX_OUTPUT_BYTES || 1073741824);
  const abort = new AbortController();
  const combined = AbortSignal.any([signal, abort.signal]);
  let timer: ReturnType<typeof setTimeout>;
  const arm = () => {
    clearTimeout(timer);
    timer = setTimeout(
      () => abort.abort(new Error('Output stream stalled')),
      120000,
    );
  };
  arm();
  const meter = new Transform({
    highWaterMark: 1024 * 1024,
    async transform(chunk: Buffer, _encoding, callback) {
      arm();
      bytes += chunk.length;
      if (bytes > max) return callback(new Error('Output size limit exceeded'));
      try {
        if (writeLocal) await writeLocal(chunk);
        if (Date.now() - last > 1000) {
          last = Date.now();
          await progress(bytes).catch(() => {
            throw new Error('Lost worker lease');
          });
        }
      } catch (error) {
        callback(error as Error);
        return;
      }
      callback(null, chunk);
    },
  });
  const upload = new Upload({
    client: storage(),
    params: {
      Bucket: bucket(),
      Key: key,
      Body: meter,
      ContentType: 'video/mp4',
    },
    partSize: 8 * 1024 * 1024,
    queueSize: 4,
    leavePartsOnError: false,
  });
  const onAbort = () => {
    void upload.abort();
    meter.destroy(new Error('Output interrupted'));
  };
  combined.addEventListener('abort', onAbort, { once: true });
  try {
    const results = await Promise.allSettled([
      pipeline(
        Readable.fromWeb(
          response.body as import('node:stream/web').ReadableStream<Uint8Array>,
        ),
        meter,
        { signal: combined },
      ).catch((e) => {
        abort.abort();
        throw e;
      }),
      upload.done().catch((e) => {
        abort.abort();
        throw e;
      }),
    ]);
    const failure = results.find((r) => r.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
    const object = await head(key);
    if (!bytes || object.ContentLength !== bytes)
      throw new AppError('EMPTY_OUTPUT', 'Output verification failed', 502);
    await progress(bytes);
    return bytes;
  } catch (e) {
    await upload.abort().catch(() => {});
    await remove(key).catch(() => {});
    throw e;
  } finally {
    clearTimeout(timer!);
    combined.removeEventListener('abort', onAbort);
  }
}
