import { AppError } from '@tikquick/shared';
import { packsPost } from '../../../../lib/packs/http';

export const POST = packsPost(async () => {
  throw new AppError(
    'CLOSED',
    'Quality pack purchases are handled via Discord tickets.',
    410,
  );
});
