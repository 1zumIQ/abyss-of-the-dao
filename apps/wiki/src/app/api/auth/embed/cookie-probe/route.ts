import {
  decodeEmbedCookieProbeRequest,
  encodeEmbedCookieProbeResponse,
} from '@daoyuan/auth/contracts';
import { probeEmbedCookie } from '@daoyuan/auth/wiki/embed-session';
import { NextRequest, NextResponse } from 'next/server';

import {
  authError,
  clearEmbedProbeCookie,
  defineAuthRoute,
  embedProbeCookieName,
  readAuthSessionRuntimeConfig,
  setEmbedProbeCookie,
} from '@/platform/auth/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function readProbeRequest(request: NextRequest) {
  try {
    return decodeEmbedCookieProbeRequest(await request.json());
  } catch {
    return null;
  }
}

export const POST = defineAuthRoute<NextRequest>({
  operation: 'probe_embed_cookie',
  attestation: 'browser-write',
  async handler(request, { stage }) {
    const parsed = await readProbeRequest(request);
    if (!parsed) return authError('INVALID_REQUEST', 400);

    const config = readAuthSessionRuntimeConfig();
    stage(parsed.operation === 'issue' ? 'issue_probe' : 'confirm_probe');
    const result = probeEmbedCookie(
      parsed,
      parsed.operation === 'confirm'
        ? request.cookies.get(embedProbeCookieName(config, parsed.challenge))?.value
        : undefined,
    );
    const response = NextResponse.json(encodeEmbedCookieProbeResponse(result));
    if (result.operation === 'issued') setEmbedProbeCookie(response, config, result.challenge);
    else if (parsed.operation === 'confirm') clearEmbedProbeCookie(response, config, parsed.challenge);
    return response;
  },
});
