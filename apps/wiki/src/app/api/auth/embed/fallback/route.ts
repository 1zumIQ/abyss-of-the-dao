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
      setAuthCookie(response, config, 'embed', inspection.requestSession.token);
    } else if (inspection.authenticated) {
      clearAuthCookies(response, config, 'primary');
    } else if (inspection.reason === 'session-invalid') {
      clearAuthCookies(response, config, 'primary', 'embed');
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
    clearAuthCookies(response, config, 'embed');
    return response;
  } catch {
    return authServiceUnavailable();
  }
}
