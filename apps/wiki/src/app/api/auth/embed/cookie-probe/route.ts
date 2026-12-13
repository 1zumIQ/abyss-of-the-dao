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
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The probe request in the body; null when the body is not one. */
function readProbeRequest(request: NextRequest) {
  return portStep(() => request.json()).pipe(
    Effect.flatMap((body) => Effect.try({ try: () => decodeEmbedCookieProbeRequest(body), catch: (cause) => cause })),
    // A body that is not a probe request is answered as an invalid request.
    Effect.catch(() => Effect.succeed(null)),
  );
}

export const POST = defineAuthRoute<NextRequest>({
  operation: 'probe_embed_cookie',
  attestation: 'browser-write',
  handler(request, { stage }) {
    return runPromise(Effect.gen(function* () {
      const parsed = yield* readProbeRequest(request);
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
    }));
  },
});
