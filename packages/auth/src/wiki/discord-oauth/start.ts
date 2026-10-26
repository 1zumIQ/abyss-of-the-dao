import 'server-only';

import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import { claimDpopConsumerAttempt, type DpopAttemptRepository } from '@daoyuan/auth/wiki/dpop-consumer';
import { claimExternalEmbedAuthAttempt, type ExternalEmbedAttemptRepository } from '@daoyuan/auth/wiki/external-embed';
import { createDiscordAuthorizeUrl } from './discord';
import { createOAuthState, createPkcePair, oauthStateCookieName } from './oauth-state';
import { parseDiscordOAuthAttemptStartRequest, parseDiscordOAuthStartRequest } from './start-request';

export type DiscordOAuthAttemptRepositories = {
  createDpopAttemptRepository(): DpopAttemptRepository;
  createExternalEmbedAttemptRepository(): ExternalEmbedAttemptRepository;
};

type StartStage = (name: 'parse_request' | 'claim_attempt' | 'create_state' | 'response') => void;

async function authorize(
  input: Parameters<typeof createOAuthState>[0],
  challenge: string,
  config: DiscordOAuthRuntimeConfig,
  stage: StartStage,
) {
  const oauth = await createOAuthState(input, config);
  const authorizeUrl = createDiscordAuthorizeUrl(config, { state: oauth.value.state, challenge });
  stage('response');
  return {
    authorizeUrl,
    stateCookie: { name: oauthStateCookieName(config, oauth.value.state), value: oauth.token },
  };
}

export async function startDiscordOAuth(
  request: Request,
  config: DiscordOAuthRuntimeConfig,
  stage: StartStage,
) {
  stage('parse_request');
  const parsed = await parseDiscordOAuthStartRequest(request, config.authOrigin);
  if (!parsed) return null;
  stage('create_state');
  const pkce = createPkcePair();
  return authorize({ ...parsed, verifier: pkce.verifier }, pkce.challenge, config, stage);
}

export async function startDiscordOAuthAttempt(
  params: URLSearchParams,
  config: DiscordOAuthRuntimeConfig,
  repositories: DiscordOAuthAttemptRepositories,
  stage: StartStage,
) {
  stage('parse_request');
  const parsed = parseDiscordOAuthAttemptStartRequest(params, config.authOrigin);
  if (!parsed) return null;
  const pkce = createPkcePair();
  stage('claim_attempt');
  const input = parsed.mode === 'dpop'
    ? await claimDpopConsumerAttempt(parsed.attemptId, repositories.createDpopAttemptRepository())
      .then(attempt => attempt ? {
        surface: 'embed' as const,
        mode: 'dpop' as const,
        returnTo: '/embed/applause' as const,
        legalVersion: attempt.data.legalVersion,
        attempt,
        verifier: pkce.verifier,
      } : null)
    : await claimExternalEmbedAuthAttempt(parsed.attemptId, repositories.createExternalEmbedAttemptRepository())
      .then(legalVersion => legalVersion ? { ...parsed, legalVersion, verifier: pkce.verifier } : null);
  if (!input) return null;
  stage('create_state');
  return authorize(input, pkce.challenge, config, stage);
}
