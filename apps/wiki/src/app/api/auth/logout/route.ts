import { NextResponse } from 'next/server';
import { evaluateBrowserWriteAttestation } from '@/platform/http/server';
import {
  AUTH_NO_STORE_HEADERS,
  authError,
  authServiceUnavailable,
  clearAuthCookies,
  readAuthSessionRuntimeConfig,
} from '@/modules/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request) {
  if (!evaluateBrowserWriteAttestation(request).ok) {
    return authError('FORBIDDEN', 403);
  }
  try {
    const config = readAuthSessionRuntimeConfig();
    const response = new NextResponse(null, { status: 204, headers: AUTH_NO_STORE_HEADERS });
    clearAuthCookies(response, config, 'primary', 'embed');
    return response;
  } catch {
    return authServiceUnavailable();
  }
}
