import { unsubscribeUserId } from '../../../../lib/marketing-email';
import { transaction } from '../../../../lib/server';

function page(title: string, body: string, status = 200) {
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title} | Forge Quality</title><main><h1>${title}</h1>${body}</main></html>`,
    {
      status,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow',
        'Content-Security-Policy':
          "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      },
    },
  );
}

function verifiedId(request: Request) {
  const secret = process.env.MARKETING_UNSUBSCRIBE_SECRET;
  const token = new URL(request.url).searchParams.get('token');
  return secret && secret.length >= 32 && token
    ? unsubscribeUserId(token, secret)
    : null;
}

export function GET(request: Request) {
  if (!verifiedId(request))
    return page(
      'Invalid unsubscribe link',
      '<p>You can change email preferences in your Forged account settings.</p>',
      400,
    );
  return page(
    'Unsubscribe from Forge Quality offers',
    '<form method="post"><button type="submit">Unsubscribe</button></form>',
  );
}

export async function POST(request: Request) {
  const userId = verifiedId(request);
  if (!userId)
    return page(
      'Invalid unsubscribe link',
      '<p>Use your account settings to unsubscribe.</p>',
      400,
    );
  try {
    await transaction(userId, async (db) => {
      await db.query(
        'update marketing_email_preferences set opted_out_at=now() where user_id=$1 and opted_out_at is null',
        [userId],
      );
    });
    return page(
      'You’re unsubscribed',
      '<p>You will no longer receive Forge Quality offer emails.</p>',
    );
  } catch {
    return page(
      'Unsubscribe temporarily unavailable',
      '<p>Try again, or unsubscribe in account settings.</p>',
      503,
    );
  }
}
