import { NextResponse } from 'next/server';
import { evaluateApplauseWriteBrowserAttestation } from '@/modules/catalog/applause/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  clearEmbedSessionCookie,
  readAuthSessionRuntimeConfig,
  readPrimaryRequestSession,
  setEmbedSessionCookie,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PUT(request: Request) {
  if (!evaluateApplauseWriteBrowserAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }
  try {
    const config = readAuthSessionRuntimeConfig();
    const primarySession = await readPrimaryRequestSession(request, config);
    const response = new NextResponse(null, {
      status: primarySession ? 204 : 401,
      headers: AUTH_NO_STORE_HEADERS,
    });
    if (primarySession) {
      setEmbedSessionCookie(response, primarySession.token, config);
    } else {
      clearEmbedSessionCookie(response, config);
    }
    return response;
  } catch {
    return authServiceUnavailable();
  }
}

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
