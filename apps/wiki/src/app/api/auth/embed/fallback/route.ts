import { NextResponse } from 'next/server';
import {
  clearAuthCookies,
  defineAuthRoute,
  inspectRequestSession,
  readAuthSessionRuntimeConfig,
  setAuthCookie,
} from '@/platform/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PUT = defineAuthRoute({
  operation: 'synchronize_embed_fallback',
  attestation: 'browser-write',
  async handler(request, { stage }) {
    const config = readAuthSessionRuntimeConfig();
    stage('inspect_session');
    const inspection = await inspectRequestSession(request, config);
    stage('update_cookies');
    const response = new NextResponse(null, { status: inspection.authenticated ? 204 : 401 });
    if (inspection.authenticated && inspection.requestSession.source === 'primary') {
      setAuthCookie(response, config, 'embed', inspection.requestSession.token);
    } else if (inspection.authenticated) {
      clearAuthCookies(response, config, 'primary');
    } else if (inspection.reason === 'session-invalid') {
      clearAuthCookies(response, config, 'primary', 'embed');
    }
    return response;
  },
});

export const DELETE = defineAuthRoute({
  operation: 'clear_embed_fallback',
  attestation: 'browser-write',
  handler(_request, { stage }) {
    const config = readAuthSessionRuntimeConfig();
    stage('update_cookies');
    const response = new NextResponse(null, { status: 204 });
    clearAuthCookies(response, config, 'embed');
    return response;
  },
});
