import 'server-only';

import {
  APPLAUSE_ORIGIN_AGE_HEADER,
  encodeApplauseErrorResponse,
  type ApplauseErrorCode,
  type EncodedApplausePostResponse,
  type EncodedApplauseRankingResponse,
  type EncodedApplauseWeeklyResponse,
  type EncodedApplauseErrorResponse,
} from '@daoyuan/applause/protocol';
import {
  APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_CHARACTER_QUOTA_POLICY,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_QUOTA_POLICY,
} from '@daoyuan/applause/domain';
import type { ApplauseQuotaSnapshot } from '@daoyuan/applause/application';
import { statsJsonResponse } from '@daoyuan/cache/stats-response';

/** CDN directives a deployment adds for a shared Cache-Control value and optional cache tag. */
export type ApplauseCdnCacheHeaders = (
  cdnCacheControl: string,
  cacheTag?: string,
) => Readonly<Record<string, string>>;

const APPLAUSE_BROWSER_CACHE_CONTROL = 'public, max-age=0, must-revalidate';

/** The quota headers of a snapshot whose bounds the script protocol has checked. */
function quotaHeaders({ appliedDelta, characters, redisNowMs, resetAtMs }: ApplauseQuotaSnapshot) {
  const resetAfterSeconds = Math.ceil((resetAtMs - redisNowMs) / 1000);
  const remaining = Math.max(0, APPLAUSE_DAILY_QUOTA_THRESHOLD - appliedDelta);
  return {
    date: new Date(redisNowMs).toUTCString(),
    rateLimit: [
      `"${APPLAUSE_QUOTA_POLICY}";r=${remaining};t=${resetAfterSeconds}`,
      ...characters.map((character) => (
        `"${APPLAUSE_CHARACTER_QUOTA_POLICY}";id=${character.characterId}`
          + `;r=${Math.max(0, APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD - character.appliedDelta)};t=${resetAfterSeconds}`
      )),
    ].join(', '),
    resetAfterSeconds,
  };
}

function setQuotaHeaders(headers: Headers, { date, rateLimit }: ReturnType<typeof quotaHeaders>): void {
  headers.set('Date', date);
  headers.set('RateLimit', rateLimit);
}

function bodyResponse(
  body: EncodedApplausePostResponse
    | EncodedApplauseErrorResponse,
  init: ResponseInit,
  head: boolean,
): Response {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(head ? null : JSON.stringify(body), { ...init, headers });
}

export function applauseSuccessResponse(
  request: Request,
  body: EncodedApplauseRankingResponse | EncodedApplauseWeeklyResponse,
  head: boolean,
  ageSeconds: number,
  cdnCacheHeaders: ApplauseCdnCacheHeaders,
): Response {
  const headers = new Headers({
    'Cache-Control': APPLAUSE_BROWSER_CACHE_CONTROL,
    [APPLAUSE_ORIGIN_AGE_HEADER]: String(ageSeconds),
    ...cdnCacheHeaders('no-store'),
  });
  return statsJsonResponse(request, JSON.stringify(body), headers, head);
}

export function applausePostSuccessResponse(
  body: EncodedApplausePostResponse,
  quota: ApplauseQuotaSnapshot,
): Response {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  setQuotaHeaders(headers, quotaHeaders(quota));
  return bodyResponse(body, {
    status: 200,
    headers,
  }, false);
}

export function applauseQuotaResponse(
  quota: ApplauseQuotaSnapshot,
  cdnCacheHeaders: ApplauseCdnCacheHeaders,
): Response {
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    ...cdnCacheHeaders('no-store'),
  });
  setQuotaHeaders(headers, quotaHeaders(quota));
  return new Response(null, { status: 204, headers });
}

export function applauseErrorResponse(options: {
  status: 400 | 401 | 403 | 405 | 413 | 415 | 429 | 503;
  code: ApplauseErrorCode;
  head?: boolean;
  retryAfterSeconds?: number;
  allow?: string;
  /** The exhausted quota; the caller may retry once it resets. */
  quota?: ApplauseQuotaSnapshot;
}): Response {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  const quota = options.quota && quotaHeaders(options.quota);
  const retryAfterSeconds = quota?.resetAfterSeconds ?? options.retryAfterSeconds;
  if (retryAfterSeconds !== undefined) headers.set('Retry-After', String(retryAfterSeconds));
  if (options.allow) headers.set('Allow', options.allow);
  if (quota) setQuotaHeaders(headers, quota);
  return bodyResponse(
    encodeApplauseErrorResponse(options.code, retryAfterSeconds),
    { status: options.status, headers },
    options.head ?? false,
  );
}
