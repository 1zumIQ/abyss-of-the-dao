import { NextRequest, NextResponse } from 'next/server';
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
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';
import {
  createRuntimeDpopAttemptRepository,
  createRuntimeEmbedGrantRepository,
  createRuntimeExternalEmbedAttemptRepository,
} from '@/platform/auth/repositories';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  let config: ReturnType<typeof readDiscordOAuthRuntimeConfig>;
  try {
    config = readDiscordOAuthRuntimeConfig();
  } catch (error) {
    const failureId = logWikiServerFailure({
      event: 'oauth_callback_failure', stage: 'config', reason: 'invalid-config', ...readRuntimeFailureFacts(error),
    }, error);
    return authServiceUnavailable(failureId);
  }
  const result = await completeDiscordOAuthCallback(request, config, {
    createDpopAttemptRepository: () => createRuntimeDpopAttemptRepository(config.environment),
    createExternalEmbedAttemptRepository: () => createRuntimeExternalEmbedAttemptRepository(config.environment),
    createEmbedGrantRepository: () => createRuntimeEmbedGrantRepository(config.environment),
    resolveDpopSubject: discordId => derivePseudonymousConsumerSubject(discordId, readConsumerSubjectRuntimeConfig()),
    reportFailure: logWikiServerFailure,
    noStoreHeaders: AUTH_NO_STORE_HEADERS,
  });
  const response = new NextResponse(result.response.body, {
    status: result.response.status,
    headers: result.response.headers,
  });
  if (result.sessionToken !== undefined) setAuthCookie(response, config, 'primary', result.sessionToken);
  if (result.stateCookieName !== undefined) clearOAuthStateCookie(response, config, result.stateCookieName);
  return response;
}
