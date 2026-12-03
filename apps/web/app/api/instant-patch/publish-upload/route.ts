import { createHash } from 'node:crypto';
import { AppError, idSchema } from '@tikquick/shared';
import { z } from 'zod';
import {
  presignUpload,
  readUploadRange,
  sealUpload,
} from '../../../../../../packages/shared/src/storage';
import { instantPatchStage } from '../../../../lib/jobs';
import { endpoint, ownJob, transaction } from '../../../../lib/server';

export const runtime = 'nodejs';
export const maxDuration = 60;

const requestSchema = z.strictObject({
  jobId: idSchema,
  action: z.enum(['prepare', 'complete']),
});

export const POST = endpoint(async (request, userId) => {
  const { jobId, action } = requestSchema.parse(await request.json());
  return transaction(userId, async (db) => {
    const job = await ownJob(db, jobId, userId, true);
    if (
      new Date(job.expires_at).getTime() <= Date.now() ||
      job.cancel_requested
    )
      throw new AppError(
        'NOT_READY',
        'This patch has expired. Patch your video again.',
        409,
      );
    if (job.status === 'completed' && job.output_object_key)
      return { url: null };
    if (job.status !== 'uploading' || job.provider_stage !== instantPatchStage)
      throw new AppError('NOT_READY', 'This patch cannot be uploaded.', 409);

    const size = Number(job.output_size_bytes);
    if (action === 'prepare')
      return { url: await presignUpload(job.pending_object_key, size) };

    const {
      prefix_bytes: prefix,
      ghost_bytes: ghost,
      boundary_sha256: digest,
    } = job.progress;
    const outputKey = `output/${userId}/${jobId}.mp4`;
    await sealUpload(job.pending_object_key, outputKey, size, async (etag) => {
      const [header, tail] = await Promise.all([
        readUploadRange(job.pending_object_key, 0, prefix - 1, etag),
        readUploadRange(job.pending_object_key, size - ghost, size - 1, etag),
      ]);
      if (
        createHash('sha256').update(header).update(tail).digest('hex') !==
        digest
      )
        throw new AppError(
          'PATCH_MISMATCH',
          'The upload did not match the Forge Engine result.',
          409,
        );
    });
    await db.query(
      "update video_jobs set status='completed',provider_stage='completed',output_object_key=$2,progress='{}',completed_at=now(),expires_at=now()+interval '24 hours' where id=$1",
      [jobId, outputKey],
    );
    return { url: null };
  });
});
