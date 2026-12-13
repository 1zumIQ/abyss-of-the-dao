import {
  authJson,
  clearAuthCookies,
  defineAuthRoute,
  inspectRequestSession,
  readAuthSessionRuntimeConfig,
  toAuthSessionResponse,
} from '@/platform/auth/server';
import { encodeAuthSessionResponse } from '@daoyuan/auth/contracts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = defineAuthRoute({
  operation: 'read_session',
  handler(request, { stage }) {
    return runPromise(Effect.gen(function* () {
      const config = readAuthSessionRuntimeConfig();
      stage('inspect_session');
      const inspection = yield* portStep(() => inspectRequestSession(request, config));
      const session = inspection.authenticated
        ? toAuthSessionResponse(inspection.requestSession.session)
        : { authenticated: false as const, reason: inspection.reason };
      stage('response');
      const response = authJson(encodeAuthSessionResponse(session));
      if (!inspection.authenticated && inspection.reason === 'session-invalid') {
        clearAuthCookies(response, config, 'primary', 'embed');
      } else if (
        inspection.authenticated
        && inspection.requestSession.source === 'embed'
      ) {
        // A successful fallback means any primary Cookie on this request was
        // unusable. Expiring it prevents every later read from retrying stale bytes.
        clearAuthCookies(response, config, 'primary');
      }
      return response;
    }));
  },
});
