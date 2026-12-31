import 'server-only';
import {
  AUTH_BROWSER_SCHEMA_VERSION,
  AUTH_FAILURE_ID_HEADER,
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
import { readRayIdHeader } from '@daoyuan/monitoring/failure-reference';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';

export const AUTH_NO_STORE_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  'Cache-Control': 'private, no-store',
  ...createWikiProviderCacheHeaders('no-store'),
});

type AuthJsonBody = SchemaEnvelope<
  typeof AUTH_BROWSER_SCHEMA_VERSION,
  AuthSessionResponse | AuthErrorResponse
>;

export function authJson(body: AuthJsonBody, status = 200): NextResponse {
  // Bodies come from the contract encoders, which already validated them.
  return NextResponse.json(body, {
    status,
    headers: AUTH_NO_STORE_HEADERS,
  });
}

export function authError(error: AuthErrorCode, status: number): Response {
  return authJson(encodeAuthErrorResponse(error), status);
}

export function authServiceUnavailable(failureId?: string): Response {
  const response = authError('AUTH_UNAVAILABLE', 503);
  if (failureId !== undefined) response.headers.set(AUTH_FAILURE_ID_HEADER, failureId);
  return response;
}

/** Records an unexpected Auth route failure and returns the ID for its response header. */
export function logAuthRequestFailure(operation: string, stage: string, request: Request, error: unknown): string {
  return logWikiServerFailure({
    event: 'auth_request_failure', operation, stage, rayId: readRayIdHeader(request.headers) ?? undefined,
  }, error);
}
