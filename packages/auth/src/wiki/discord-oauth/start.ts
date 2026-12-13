import 'server-only';

import { createHash, randomBytes } from 'node:crypto';
import { parseCookie } from 'cookie';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import { claimDpopConsumerAttempt, type DpopAttemptRepository } from '@daoyuan/auth/wiki/dpop-consumer';
import { claimExternalEmbedAuthAttempt, type ExternalEmbedAttemptRepository } from '@daoyuan/auth/wiki/external-embed';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { createDiscordAuthorizeUrl } from './discord';
import { createOAuthState, createPkcePair, oauthStateCookieName } from './oauth-state';
import { parseDiscordOAuthAttemptStartRequest, parseDiscordOAuthStartRequest } from './start-request';

export type DiscordOAuthAttemptRepositories = {
  createDpopAttemptRepository(): DpopAttemptRepository;
  createExternalEmbedAttemptRepository(): ExternalEmbedAttemptRepository;
};

type StartStage = (name: 'parse_request' | 'claim_attempt' | 'create_state' | 'response') => void;

type StartCookie = Readonly<{ name: string; value: string }>;

/**
 * A bound attempt start. `started` redirects to Discord with this start's OAuth
 * state Cookie; when the request carried a claim Cookie, `claimCookieName`
 * names it for the redirect to clear. `unsettled` means a step from the claim on
 * failed: the claim may have committed and lost only its reply, so the failure
 * response keeps `claimCookie` and this browser's next start of the attempt
 * presents the token the claim is bound to.
 */
export type DiscordOAuthAttemptStart =
  | Readonly<{ kind: 'invalid' }>
  | Readonly<{
      kind: 'started';
      authorizeUrl: string;
      stateCookie: StartCookie;
      claimCookieName?: string;
    }>
  | Readonly<{ kind: 'unsettled'; error: unknown; claimCookie: StartCookie }>;

const CLAIM_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/u;

/** Each attempt has its own claim Cookie, so starts of different attempts never reuse or clear one another's token. */
function claimCookieName(config: DiscordOAuthRuntimeConfig, attemptId: string): string {
  const attemptTag = createHash('sha256').update(attemptId, 'ascii').digest('base64url').slice(0, 16);
  return `${config.oauthCookiePrefix}claim-${attemptTag}`;
}

function readClaimToken(request: Request, name: string): string | null {
  const header = request.headers.get('cookie');
  const value = header ? parseCookie(header, { decode: (candidate) => candidate })[name] : undefined;
  return value !== undefined && CLAIM_TOKEN_PATTERN.test(value) ? value : null;
}

const authorize = Effect.fn('auth.authorize')(function* (
  input: Parameters<typeof createOAuthState>[0],
  challenge: string,
  config: DiscordOAuthRuntimeConfig,
  stage: StartStage,
) {
  const oauth = yield* createOAuthState(input, config);
  const authorizeUrl = createDiscordAuthorizeUrl(config, { state: oauth.value.state, challenge });
  stage('response');
  return {
    authorizeUrl,
    stateCookie: { name: oauthStateCookieName(config, oauth.value.state), value: oauth.token },
  };
});

export const startDiscordOAuth = Effect.fn('auth.start-discord-oauth')(function* (
  request: Request,
  config: DiscordOAuthRuntimeConfig,
  stage: StartStage,
) {
  stage('parse_request');
  const parsed = yield* parseDiscordOAuthStartRequest(request, config.authOrigin);
  if (!parsed) return null;
  stage('create_state');
  const pkce = createPkcePair();
  return yield* authorize({ ...parsed, verifier: pkce.verifier }, pkce.challenge, config, stage);
});

/**
 * Starts Discord sign-in for a bound attempt. The claim moves the attempt from
 * `created` to `started` once, bound to the digest of a random claim token, and
 * only a request presenting that token can start the attempt again. A failed
 * start keeps the token in a Cookie, so a claim whose reply was lost stays
 * recoverable by the browser that sent it, while a copied start URL still
 * cannot claim an attempt another browser started. Every start draws fresh
 * PKCE and OAuth state, and the attempt's expiry is unchanged.
 */
export const startDiscordOAuthAttempt = Effect.fn('auth.start-discord-oauth-attempt')(function* (
  request: Request,
  config: DiscordOAuthRuntimeConfig,
  repositories: DiscordOAuthAttemptRepositories,
  stage: StartStage,
): Effect.fn.Return<DiscordOAuthAttemptStart, unknown> {
  stage('parse_request');
  const parsed = parseDiscordOAuthAttemptStartRequest(new URL(request.url).searchParams, config.authOrigin);
  if (!parsed) return { kind: 'invalid' };
  const cookieName = claimCookieName(config, parsed.attemptId);
  const presentedToken = readClaimToken(request, cookieName);
  const claimCookie = { name: cookieName, value: presentedToken ?? randomBytes(32).toString('base64url') };
  const claimDigest = createHash('sha256').update(claimCookie.value, 'ascii').digest('hex');
  const pkce = createPkcePair();
  const claimAndAuthorize = Effect.gen(function* () {
    stage('claim_attempt');
    const input = parsed.mode === 'dpop'
      ? yield* claimDpopConsumerAttempt(parsed.attemptId, claimDigest, repositories.createDpopAttemptRepository())
        .pipe(Effect.map((attempt) => attempt ? {
          surface: 'embed' as const,
          mode: 'dpop' as const,
          returnTo: '/embed/applause' as const,
          legalVersion: attempt.data.legalVersion,
          attempt,
          verifier: pkce.verifier,
        } : null))
      : yield* portStep(() => claimExternalEmbedAuthAttempt(
        parsed.attemptId,
        claimDigest,
        repositories.createExternalEmbedAttemptRepository(),
      )).pipe(Effect.map((legalVersion) => legalVersion ? { ...parsed, legalVersion, verifier: pkce.verifier } : null));
    if (!input) return { kind: 'invalid' } as const;
    stage('create_state');
    const started = yield* authorize(input, pkce.challenge, config, stage);
    return {
      kind: 'started',
      ...started,
      ...(presentedToken === null ? {} : { claimCookieName: cookieName }),
    } as const;
  });
  return yield* claimAndAuthorize.pipe(
    // From the claim on, any failure may follow a committed claim, so each one is `unsettled`
    // and keeps the claim Cookie; the route reports the error it carries.
    Effect.catchDefect(Effect.fail),
    Effect.catch((error) => Effect.succeed<DiscordOAuthAttemptStart>({ kind: 'unsettled', error, claimCookie })),
  );
});
