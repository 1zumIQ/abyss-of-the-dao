import { NextResponse } from 'next/server';
import { evaluateBrowserWriteAttestation } from '@/platform/http/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  clearEmbedSessionCookie,
  clearPrimarySessionCookie,
  clearSessionCookies,
  inspectRequestSession,
  readAuthSessionRuntimeConfig,
  setEmbedSessionCookie,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PUT(request: Request) {
  if (!evaluateBrowserWriteAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }
  try {
    const config = readAuthSessionRuntimeConfig();
    const inspection = await inspectRequestSession(request, config);
    const response = new NextResponse(null, {
      status: inspection.authenticated ? 204 : 401,
      headers: AUTH_NO_STORE_HEADERS,
    });
    if (inspection.authenticated && inspection.requestSession.source === 'primary') {
      setEmbedSessionCookie(response, inspection.requestSession.token, config);
    } else if (inspection.authenticated) {
      clearPrimarySessionCookie(response, config);
    } else if (inspection.reason === 'session-invalid') {
      clearSessionCookies(response, config);
    }
    return response;
  } catch {
    return authServiceUnavailable();
  }
}

export function DELETE(request: Request) {
  if (!evaluateBrowserWriteAttestation(request).ok) {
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
