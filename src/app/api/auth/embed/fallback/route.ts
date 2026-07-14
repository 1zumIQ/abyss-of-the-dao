import { NextResponse } from 'next/server';
import { evaluateApplauseWriteBrowserAttestation } from '../../../../../server/applause/browser-attestation';
import { clearEmbedSessionCookie } from '../../../../../server/auth/cookies';
import { readAuthSessionRuntimeConfig } from '../../../../../server/auth/config';
import { AUTH_NO_STORE_HEADERS, authJson, authServiceUnavailable } from '../../../../../server/auth/response';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function DELETE(request: Request) {
  if (!evaluateApplauseWriteBrowserAttestation(request).ok) {
    return authJson({ error: 'FORBIDDEN' }, 403);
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
