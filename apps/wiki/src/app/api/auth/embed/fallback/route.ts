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
  logAuthRequestFailure,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PUT(request: Request) {
  if (!evaluateBrowserWriteAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }
  let stage = 'config';
  try {
    const config = readAuthSessionRuntimeConfig();
    stage = 'inspect_session';
    const inspection = await inspectRequestSession(request, config);
    stage = 'update_cookies';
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
  } catch (error) {
    return authServiceUnavailable(logAuthRequestFailure('synchronize_embed_fallback', stage, error));
  }
}

export function DELETE(request: Request) {
  if (!evaluateBrowserWriteAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }
  let stage = 'config';
  try {
    const config = readAuthSessionRuntimeConfig();
    stage = 'update_cookies';
    const response = new NextResponse(null, { status: 204, headers: AUTH_NO_STORE_HEADERS });
    clearEmbedSessionCookie(response, config);
    return response;
  } catch (error) {
    return authServiceUnavailable(logAuthRequestFailure('clear_embed_fallback', stage, error));
  }
}
