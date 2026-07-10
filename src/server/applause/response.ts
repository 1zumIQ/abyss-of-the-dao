import 'server-only';

import {
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseErrorCode,
  type ApplauseErrorResponse,
} from '../../applause/contracts';

export const APPLAUSE_SUCCESS_CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=0, must-revalidate',
  'Vercel-CDN-Cache-Control': 'public, s-maxage=5, stale-while-revalidate=10',
} as const;

const ERROR_MESSAGES: Record<ApplauseErrorCode, string> = {
  INVALID_REQUEST: '请求格式无效',
  NOT_FOUND: '人物不存在',
  METHOD_NOT_ALLOWED: '请求方法不受支持',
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

export function applauseSuccessResponse(body: unknown, head = false): Response {
  return bodyResponse(body, {
    status: 200,
    headers: APPLAUSE_SUCCESS_CACHE_HEADERS,
  }, head);
}

export function applausePostSuccessResponse(body: unknown): Response {
  return bodyResponse(body, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  }, false);
}

export function applauseErrorResponse(options: {
  status: 400 | 404 | 405 | 413 | 415 | 429 | 503;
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

