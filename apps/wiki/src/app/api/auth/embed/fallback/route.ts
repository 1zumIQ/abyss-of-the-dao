import { NextResponse } from 'next/server';
import { evaluateBrowserWriteAttestation } from '@/platform/http/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  clearAuthCookies,
  inspectRequestSession,
  readAuthSessionRuntimeConfig,
  setAuthCookie,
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
      setAuthCookie(response, config, 'embed', inspection.requestSession.token);
    } else if (inspection.authenticated) {
      clearAuthCookies(response, config, 'primary');
    } else if (inspection.reason === 'session-invalid') {
      clearAuthCookies(response, config, 'primary', 'embed');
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
    clearAuthCookies(response, config, 'embed');
    return response;
  } catch (error) {
    return authServiceUnavailable(logAuthRequestFailure('clear_embed_fallback', stage, error));
  }
}
