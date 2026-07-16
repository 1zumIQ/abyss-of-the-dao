import { NextResponse } from 'next/server';
import { evaluateApplauseWriteBrowserAttestation } from '@/modules/catalog/applause/server';
import {
  AUTH_NO_STORE_HEADERS,
  authJson,
  authServiceUnavailable,
  clearSessionCookies,
  readAuthSessionRuntimeConfig,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  if (!evaluateApplauseWriteBrowserAttestation(request).ok) {
    return authJson({ error: 'FORBIDDEN' }, 403);
  }
  try {
    const config = readAuthSessionRuntimeConfig();
    const response = new NextResponse(null, { status: 204, headers: AUTH_NO_STORE_HEADERS });
    clearSessionCookies(response, config);
    return response;
  } catch {
    return authServiceUnavailable();
  }
}
