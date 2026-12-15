import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { NextRequest, NextResponse } from 'next/server';
import { runServerEffect } from '@daoyuan/monitoring/effect';
import { readRuntimeFailureFacts } from '@daoyuan/monitoring/failure-phase';
import { completeDiscordOAuthCallback } from '@daoyuan/auth/wiki/discord-oauth';
import { derivePseudonymousConsumerSubject } from '@daoyuan/auth/server/dpop-consumer';
import {
  authServiceUnavailable,
  clearOAuthStateCookie,
  readConsumerSubjectRuntimeConfig,
  readDiscordOAuthRuntimeConfig,
  setAuthCookie,
} from '@/platform/auth/server';
import { AUTH_NO_STORE_HEADERS } from '@/platform/auth/server/response';
import { logWikiServerFailure, logWikiServerWarning } from '@daoyuan/wiki-observability/server';
import {
  createRuntimeDpopAttemptRepository,
  createRuntimeEmbedGrantRepository,
  createRuntimeExternalEmbedAttemptRepository,
} from '@/platform/auth/repositories';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The Discord OAuth runtime configuration cannot be read; the callback cannot start. */
class DiscordOAuthConfigInvalid extends Data.TaggedError('DiscordOAuthConfigInvalid')<{ readonly cause: unknown }> {}

const completeCallback = Effect.fn('wiki.auth.discord-callback')(function* (request: NextRequest) {
  const config = yield* Effect.try({
    try: readDiscordOAuthRuntimeConfig,
    catch: (cause) => new DiscordOAuthConfigInvalid({ cause }),
  });
  // The callback flow answers its own failures with a page; a rejection it did not answer is a defect.
  const result = yield* Effect.promise(() => completeDiscordOAuthCallback(request, config, {
    createDpopAttemptRepository: () => createRuntimeDpopAttemptRepository(config.environment),
    createExternalEmbedAttemptRepository: () => createRuntimeExternalEmbedAttemptRepository(config.environment),
    createEmbedGrantRepository: () => createRuntimeEmbedGrantRepository(config.environment),
    resolveDpopSubject: discordId => derivePseudonymousConsumerSubject(discordId, readConsumerSubjectRuntimeConfig()),
    reportFailure: logWikiServerFailure,
    reportWarning: logWikiServerWarning,
    noStoreHeaders: AUTH_NO_STORE_HEADERS,
  }));
  const response = new NextResponse(result.response.body, {
    status: result.response.status,
    headers: result.response.headers,
  });
  if (result.sessionToken !== undefined) setAuthCookie(response, config, 'primary', result.sessionToken);
  if (result.stateCookieName !== undefined) clearOAuthStateCookie(response, config, result.stateCookieName);
  return response;
});

export function GET(request: NextRequest): Promise<Response> {
  return runServerEffect(completeCallback(request).pipe(
    Effect.catchTag('DiscordOAuthConfigInvalid', ({ cause }) => Effect.sync(() => {
      const failureId = logWikiServerFailure({
        event: 'oauth_callback_failure', stage: 'config', reason: 'invalid-config', ...readRuntimeFailureFacts(cause),
      }, cause);
      return authServiceUnavailable(failureId);
    })),
  ));
}
