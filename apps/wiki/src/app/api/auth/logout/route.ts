import { NextResponse } from 'next/server';
import {
  clearAuthCookies,
  defineAuthRoute,
  readAuthSessionRuntimeConfig,
} from '@/platform/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = defineAuthRoute({
  operation: 'logout',
  attestation: 'browser-write',
  handler(_request, { stage }) {
    const config = readAuthSessionRuntimeConfig();
    stage('clear_cookies');
    const response = new NextResponse(null, { status: 204 });
    clearAuthCookies(response, config, 'primary', 'embed');
    return response;
  },
});
