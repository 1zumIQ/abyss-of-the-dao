import 'server-only';

import {
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  APPLAUSE_ORIGIN_AGE_HEADER,
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseErrorCode,
  type ApplauseErrorResponse,
} from '../../applause/contracts';

const APPLAUSE_BROWSER_CACHE_CONTROL = 'public, max-age=0, must-revalidate';

export type ApplauseSuccessCachePolicy = {
  originAgeSeconds: number;
  sharedMaxAgeSeconds: number;
};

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
  return {
    originAgeSeconds: Math.max(0, Math.ceil((responseAtMs - snapshotAtMs) / 1000)),
    sharedMaxAgeSeconds: Math.max(
      0,
      Math.min(
        APPLAUSE_FULL_CHAIN_FRESH_MS / 1000,
        Math.floor((freshUntilMs - responseAtMs) / 1000),
      ),
    ),
  };
}

const ERROR_MESSAGES: Record<ApplauseErrorCode, string> = {
  INVALID_REQUEST: '请求格式无效',
  METHOD_NOT_ALLOWED: '请求方法不受支持',
  FORBIDDEN: '请求来源不受支持',
  PAYLOAD_TOO_LARGE: '请求体过大',
  UNSUPPORTED_MEDIA_TYPE: '仅支持 UTF-8 JSON',
  RATE_LIMITED: '请求过于频繁',
  SERVICE_UNAVAILABLE: '服务暂时不可用',
};

function bodyResponse(
  body: unknown,
  init: ResponseInit,
  head: boolean,
): Response {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(head ? null : JSON.stringify(body), { ...init, headers });
}

export function applauseSuccessResponse(
  body: unknown,
  head: boolean,
  cachePolicy: ApplauseSuccessCachePolicy,
  cacheTag: string,
): Response {
  const sharedCacheControl = cachePolicy.sharedMaxAgeSeconds > 0
    ? `public, s-maxage=${cachePolicy.sharedMaxAgeSeconds}`
    : 'no-store';
  return bodyResponse(body, {
    status: 200,
    headers: {
      'Cache-Control': APPLAUSE_BROWSER_CACHE_CONTROL,
      'Vercel-CDN-Cache-Control': sharedCacheControl,
      'Vercel-Cache-Tag': cacheTag,
      [APPLAUSE_ORIGIN_AGE_HEADER]: String(cachePolicy.originAgeSeconds),
    },
  }, head);
}

export function applausePostSuccessResponse(body: unknown): Response {
  return bodyResponse(body, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  }, false);
}

export function applauseErrorResponse(options: {
  status: 400 | 403 | 405 | 413 | 415 | 429 | 503;
  code: ApplauseErrorCode;
  head?: boolean;
  retryAfterSeconds?: number;
  allow?: string;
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
  return bodyResponse(body, { status: options.status, headers }, options.head ?? false);
}
