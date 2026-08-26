import 'server-only';

import {
  daoyuanWikiLegalVersionSchema,
  dpopAttemptIdSchema,
  isAuthRequestId,
  isAuthSurface,
  isAuthWindowMode,
  isExternalAuthAttemptId,
  isExternalAuthEmbedReturnTo,
  type AuthSurface,
  type AuthWindowMode,
  type DaoyuanWikiLegalVersion,
} from '@daoyuan/auth/contracts';
import { normalizeAuthReturnTo } from './oauth-state';

export type DiscordOAuthStartRequest =
  | {
      surface: AuthSurface;
      mode: AuthWindowMode;
      returnTo: string;
      legalVersion: DaoyuanWikiLegalVersion;
      requestId?: string;
    }
  | {
      surface: 'embed';
      mode: 'external';
      returnTo: string;
      legalVersion: DaoyuanWikiLegalVersion;
      attemptId: string;
    }
  | {
      mode: 'dpop';
      legalVersion: DaoyuanWikiLegalVersion;
      attemptId: string;
    };

function hasOnlySingleValues(params: URLSearchParams, allowedKeys: ReadonlySet<string>): boolean {
  const counts = new Map<string, number>();
  for (const key of params.keys()) {
    if (!allowedKeys.has(key)) return false;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.values()].every((count) => count === 1);
}

export function parseDiscordOAuthStartRequest(
  params: URLSearchParams,
  authOrigin: string,
): DiscordOAuthStartRequest | null {
  const legalVersionResult = daoyuanWikiLegalVersionSchema.safeParse(
    params.get('legalVersion'),
  );
  if (!legalVersionResult.success) return null;
  const legalVersion = legalVersionResult.data;
  const modeValue = params.get('mode');
  if (modeValue === 'dpop') {
    if (!hasOnlySingleValues(
      params,
      new Set(['mode', 'attemptId', 'legalVersion']),
    )) return null;
    const attemptId = params.get('attemptId');
    return dpopAttemptIdSchema.safeParse(attemptId).success
      ? { mode: 'dpop', legalVersion, attemptId: attemptId! }
      : null;
  }
  if (modeValue === 'external') {
    if (!hasOnlySingleValues(
      params,
      new Set(['mode', 'surface', 'returnTo', 'attemptId', 'legalVersion']),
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
      legalVersion,
      attemptId,
    };
  }

  if (!hasOnlySingleValues(
    params,
    new Set(['mode', 'surface', 'returnTo', 'requestId', 'legalVersion']),
  )) return null;
  const surfaceValue = params.get('surface');
  const returnTo = normalizeAuthReturnTo(params.get('returnTo'), authOrigin);
  const requestIdValue = params.get('requestId');
  const requestId = requestIdValue === null ? null : (
    isAuthRequestId(requestIdValue) ? requestIdValue : null
  );
  if (
    !isAuthSurface(surfaceValue)
    || !isAuthWindowMode(modeValue)
    || !returnTo
    || (requestIdValue !== null && !requestId)
    || (surfaceValue === 'embed' && (modeValue !== 'popup' || !requestId))
  ) return null;
  return {
    surface: surfaceValue,
    mode: modeValue,
    returnTo,
    legalVersion,
    ...(requestId ? { requestId } : {}),
  };
}
