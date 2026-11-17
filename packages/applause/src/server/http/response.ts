import 'server-only';

import {
  APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  APPLAUSE_ORIGIN_AGE_HEADER,
  APPLAUSE_SCHEMA_VERSION,
  applauseHttpResponseSchema,
  encodeApplauseErrorResponse,
  type ApplauseErrorCode,
  type ApplauseErrorResponse,
  type EncodedApplausePostResponse,
  type EncodedApplauseRankingResponse,
  type EncodedApplauseWeeklyResponse,
  type EncodedApplauseErrorResponse,
} from '@daoyuan/applause/protocol';
import {
  APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED,
  APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_CHARACTER_QUOTA_POLICY,
  APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS,
  APPLAUSE_DAILY_QUOTA_MAX_APPLIED,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_QUOTA_POLICY,
} from '@daoyuan/applause/domain';
import type { ApplauseQuotaSnapshot } from '@daoyuan/applause/application';

/** CDN directives a deployment adds for a shared Cache-Control value and optional cache tag. */
export type ApplauseCdnCacheHeaders = (
  cdnCacheControl: string,
  cacheTag?: string,
) => Readonly<Record<string, string>>;

const APPLAUSE_BROWSER_CACHE_CONTROL = 'public, max-age=0, must-revalidate';

export type ApplauseSuccessCachePolicy = {
  originAgeSeconds: number;
  sharedMaxAgeSeconds: number;
};

export type ApplauseQuotaResponseMetadata = {
  characters: Array<{
    characterId: number;
    remaining: number;
  }>;
  date: string;
  rateLimit: string;
  remaining: number;
  resetAfterSeconds: number;
};

export function getApplauseQuotaResponseMetadata(
  snapshot: ApplauseQuotaSnapshot,
): ApplauseQuotaResponseMetadata {
  const { appliedDelta, redisNowMs, resetAtMs } = snapshot;
  const resetAfterMs = resetAtMs - redisNowMs;
  if (
    !Number.isSafeInteger(appliedDelta)
    || appliedDelta < 0
    || appliedDelta > APPLAUSE_DAILY_QUOTA_MAX_APPLIED
    || !Number.isFinite(redisNowMs)
    || redisNowMs <= 0
    || !Number.isSafeInteger(resetAtMs)
    || resetAfterMs <= 0
    || resetAfterMs > APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS * 1000
  ) {
    throw new Error('Invalid applause quota response metadata');
  }
  const remaining = Math.max(0, APPLAUSE_DAILY_QUOTA_THRESHOLD - appliedDelta);
  const seenCharacterIds = new Set<number>();
  const characters = snapshot.characters.map(({ characterId, appliedDelta: characterApplied }) => {
    if (
      !Number.isSafeInteger(characterId)
      || characterId <= 0
      || seenCharacterIds.has(characterId)
      || !Number.isSafeInteger(characterApplied)
      || characterApplied < 0
      || characterApplied > APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED
    ) {
      throw new Error('Invalid applause character quota response metadata');
    }
    seenCharacterIds.add(characterId);
    return {
      characterId,
      remaining: Math.max(
        0,
        APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD - characterApplied,
      ),
    };
  });
  const resetAfterSeconds = Math.min(
    APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS,
    Math.max(1, Math.ceil(resetAfterMs / 1000)),
  );
  return {
    characters,
    date: new Date(redisNowMs).toUTCString(),
    rateLimit: [
      '"' + APPLAUSE_QUOTA_POLICY + '";r=' + remaining + ';t=' + resetAfterSeconds,
      ...characters.map(({ characterId, remaining: characterRemaining }) => (
        '"' + APPLAUSE_CHARACTER_QUOTA_POLICY + '";id=' + characterId
          + ';r=' + characterRemaining + ';t=' + resetAfterSeconds
      )),
    ].join(', '),
    remaining,
    resetAfterSeconds,
  };
}

function setQuotaHeaders(headers: Headers, quota: ApplauseQuotaSnapshot): void {
  const metadata = getApplauseQuotaResponseMetadata(quota);
  headers.set('Date', metadata.date);
  headers.set('RateLimit', metadata.rateLimit);
}

export function getApplauseSuccessCachePolicy(
  snapshotAtMs: number,
  freshUntilMs: number,
  responseAtMs: number,
): ApplauseSuccessCachePolicy {
  if (![snapshotAtMs, freshUntilMs, responseAtMs].every(Number.isFinite)) {
    throw new Error('Invalid applause cache policy timestamp');
  }
  if (snapshotAtMs > responseAtMs || freshUntilMs < snapshotAtMs) {
    throw new Error('Invalid applause cache policy ordering');
  }
  // Origin age rounds up and HTTP Age is an integer number of seconds. Reserve
  // the delivery headroom so cache age plus the next foreground request cannot
  // consume the client's full 15s propagation budget at receipt.
  const remainingSharedMs = freshUntilMs - responseAtMs - APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS;
  return {
    originAgeSeconds: Math.max(0, Math.ceil((responseAtMs - snapshotAtMs) / 1000)),
    sharedMaxAgeSeconds: Math.max(
      0,
      Math.min(
        (APPLAUSE_FULL_CHAIN_FRESH_MS - APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS) / 1000,
        Math.floor(remainingSharedMs / 1000),
      ),
    ),
  };
}

const ERROR_MESSAGES: Record<ApplauseErrorCode, string> = {
  INVALID_REQUEST: "Invalid request format",
  METHOD_NOT_ALLOWED: "Request method is not supported",
  UNAUTHORIZED: "Sign in with Discord first",
  FORBIDDEN: "Request origin is not supported",
  PAYLOAD_TOO_LARGE: "Request body is too large",
  UNSUPPORTED_MEDIA_TYPE: "Only UTF-8 JSON is supported",
  RATE_LIMITED: "Too many requests",
  SERVICE_UNAVAILABLE: "Service is temporarily unavailable",
};

function bodyResponse(
  body: EncodedApplauseRankingResponse
    | EncodedApplauseWeeklyResponse
    | EncodedApplausePostResponse
    | EncodedApplauseErrorResponse,
  init: ResponseInit,
  head: boolean,
): Response {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  const encoded = applauseHttpResponseSchema.parse(body);
  return new Response(head ? null : JSON.stringify(encoded), { ...init, headers });
}

export function applauseSuccessResponse(
  body: EncodedApplauseRankingResponse | EncodedApplauseWeeklyResponse,
  head: boolean,
  cachePolicy: ApplauseSuccessCachePolicy,
  cacheTag: string,
  cdnCacheHeaders: ApplauseCdnCacheHeaders,
  metadataHeaders?: HeadersInit,
): Response {
  const sharedCacheControl = cachePolicy.sharedMaxAgeSeconds > 0
    ? `public, s-maxage=${cachePolicy.sharedMaxAgeSeconds}`
    : 'no-store';
  const headers = new Headers(metadataHeaders);
  headers.set('Cache-Control', APPLAUSE_BROWSER_CACHE_CONTROL);
  for (const [name, value] of Object.entries(
    cdnCacheHeaders(sharedCacheControl, cacheTag),
  )) {
    headers.set(name, value);
  }
  headers.set(APPLAUSE_ORIGIN_AGE_HEADER, String(cachePolicy.originAgeSeconds));
  return bodyResponse(body, {
    status: 200,
    headers,
  }, head);
}

export function applausePostSuccessResponse(
  body: EncodedApplausePostResponse,
  quota: ApplauseQuotaSnapshot,
): Response {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  setQuotaHeaders(headers, quota);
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
  setQuotaHeaders(headers, quota);
  return new Response(null, { status: 204, headers });
}

export function applauseErrorResponse(options: {
  status: 400 | 401 | 403 | 405 | 413 | 415 | 429 | 503;
  code: ApplauseErrorCode;
  head?: boolean;
  retryAfterSeconds?: number;
  allow?: string;
  quota?: ApplauseQuotaSnapshot;
}): Response {
  const body: ApplauseErrorResponse = {
    schemaVersion: APPLAUSE_SCHEMA_VERSION,
    error: {
      code: options.code,
      message: ERROR_MESSAGES[options.code],
      ...(options.retryAfterSeconds === undefined
        ? {}
        : { retryAfterSeconds: options.retryAfterSeconds }),
    },
  };
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (options.retryAfterSeconds !== undefined) {
    headers.set('Retry-After', String(options.retryAfterSeconds));
  }
  if (options.allow) headers.set('Allow', options.allow);
  if (options.quota) setQuotaHeaders(headers, options.quota);
  return bodyResponse(
    encodeApplauseErrorResponse(body),
    { status: options.status, headers },
    options.head ?? false,
  );
}
