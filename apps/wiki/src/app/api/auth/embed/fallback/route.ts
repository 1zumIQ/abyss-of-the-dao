import { NextResponse } from 'next/server';
import { evaluateApplauseWriteBrowserAttestation } from '@/modules/catalog/applause/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  clearEmbedSessionCookie,
  readAuthSessionRuntimeConfig,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function DELETE(request: Request) {
  if (!evaluateApplauseWriteBrowserAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }
  try {
    const config = readAuthSessionRuntimeConfig();
    const response = new NextResponse(null, { status: 204, headers: AUTH_NO_STORE_HEADERS });
    clearEmbedSessionCookie(response, config);
    return response;
  } catch {
    return authServiceUnavailable();
  }
}
