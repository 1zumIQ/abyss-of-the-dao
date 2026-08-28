import 'server-only';
import {
  AUTH_BROWSER_SCHEMA_VERSION,
  authHttpResponseSchema,
  encodeAuthErrorResponse,
  type AuthErrorCode,
  type AuthErrorResponse,
  type AuthSessionResponse,
} from '@daoyuan/auth/contracts';
import type { SchemaEnvelope } from '@daoyuan/schema/versioned-envelope';
import { NextResponse } from 'next/server';
import {
  createWikiProviderCacheHeaders,
} from '#wiki/provider/cache-headers';

export const AUTH_NO_STORE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Cache-Control': 'private, no-store',
  ...createWikiProviderCacheHeaders('no-store'),
});

type AuthJsonBody = SchemaEnvelope<
  typeof AUTH_BROWSER_SCHEMA_VERSION,
  AuthSessionResponse | AuthErrorResponse
>;

export function authJson(body: AuthJsonBody, status = 200): NextResponse {
  return NextResponse.json(authHttpResponseSchema.parse(body), {
    status,
    headers: AUTH_NO_STORE_HEADERS,
  });
}

export function authError(error: AuthErrorCode, status: number): Response {
  return authJson(encodeAuthErrorResponse(error), status);
}

export function authServiceUnavailable(): Response {
  return authError('AUTH_UNAVAILABLE', 503);
}
