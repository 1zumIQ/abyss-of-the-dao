import 'server-only';

import {
  discordAuthStartRequestCodec,
  dpopAttemptIdSchema,
  isExternalAuthAttemptId,
  isExternalAuthEmbedReturnTo,
  type DiscordAuthStartRequest,
} from '@daoyuan/auth/contracts';
import {
  contentLengthExceedsLimit,
  hasIdentityContentEncoding,
  parseUtf8Json,
  readBoundedRequestBody,
} from '@/platform/http';
import { normalizeAuthReturnTo } from './oauth-state';

const MAX_DISCORD_AUTH_START_BODY_BYTES = 4_096;

export type DiscordOAuthAttemptStartRequest =
  | {
      surface: 'embed';
      mode: 'external';
      returnTo: string;
      attemptId: string;
    }
  | {
      mode: 'dpop';
      attemptId: string;
    };

function supportedJsonContentType(value: string | null): boolean {
  if (!value) return false;
  return /^application\/json(?:\s*;\s*charset=(?:utf-8|"utf-8"))?$/iu.test(value);
}

function hasOnlySingleValues(
  params: URLSearchParams,
  allowedKeys: ReadonlySet<string>,
): boolean {
  const counts = new Map<string, number>();
  for (const key of params.keys()) {
    if (!allowedKeys.has(key)) return false;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.values()].every((count) => count === 1);
}

export async function parseDiscordOAuthStartRequest(
  request: Request,
  authOrigin: string,
): Promise<DiscordAuthStartRequest | null> {
  if (
    contentLengthExceedsLimit(
      request.headers.get('content-length'),
      MAX_DISCORD_AUTH_START_BODY_BYTES,
    )
    || !hasIdentityContentEncoding(request.headers.get('content-encoding'))
    || !supportedJsonContentType(request.headers.get('content-type'))
  ) return null;

  let body: Awaited<ReturnType<typeof readBoundedRequestBody>>;
  try {
    body = await readBoundedRequestBody(request, MAX_DISCORD_AUTH_START_BODY_BYTES);
  } catch {
    return null;
  }
  if (!body || body === 'too-large') return null;

  let value: unknown;
  try {
    value = parseUtf8Json(body);
  } catch {
    return null;
  }
  const decoded = discordAuthStartRequestCodec.safeDecode(value);
  if (!decoded.success) return null;
  const parsed = decoded.data.data;
  const returnTo = normalizeAuthReturnTo(parsed.returnTo, authOrigin);
  return returnTo ? { ...parsed, returnTo } : null;
}

export function parseDiscordOAuthAttemptStartRequest(
  params: URLSearchParams,
  authOrigin: string,
): DiscordOAuthAttemptStartRequest | null {
  const modeValue = params.get('mode');
  if (modeValue === 'dpop') {
    if (!hasOnlySingleValues(params, new Set(['mode', 'attemptId']))) return null;
    const attemptId = params.get('attemptId');
    return dpopAttemptIdSchema.safeParse(attemptId).success
      ? { mode: 'dpop', attemptId: attemptId! }
      : null;
  }
  if (modeValue !== 'external') return null;
  if (!hasOnlySingleValues(
    params,
    new Set(['mode', 'surface', 'returnTo', 'attemptId']),
  )) return null;
  const returnTo = normalizeAuthReturnTo(params.get('returnTo'), authOrigin);
  const attemptId = params.get('attemptId');
  if (
    params.get('surface') !== 'embed'
    || !returnTo
    || !isExternalAuthEmbedReturnTo(returnTo)
    || !isExternalAuthAttemptId(attemptId)
  ) return null;
  return {
    surface: 'embed',
    mode: 'external',
    returnTo,
    attemptId,
  };
}
