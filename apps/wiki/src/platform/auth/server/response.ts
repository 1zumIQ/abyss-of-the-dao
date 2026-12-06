import 'server-only';
import {
  AUTH_BROWSER_SCHEMA_VERSION,
  AUTH_FAILURE_ID_HEADER,
  encodeAuthErrorResponse,
  type AuthErrorCode,
  type AuthErrorResponse,
  type AuthSessionResponse,
} from '@daoyuan/auth/contracts';
import { readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';
import type { SchemaEnvelope } from '@daoyuan/schema/versioned-envelope';
import { NextResponse } from 'next/server';
import {
  createWikiProviderCacheHeaders,
} from '#wiki/provider/cache-headers';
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
export function logAuthRequestFailure(operation: string, stage: string, error: unknown): string {
  return logWikiServerFailure({
    event: 'auth_request_failure', operation, stage,
    ...(error === undefined ? {} : readRuntimeFailureFacts(error)),
  }, error);
}
