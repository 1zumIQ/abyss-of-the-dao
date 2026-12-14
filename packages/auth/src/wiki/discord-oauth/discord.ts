import 'server-only';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';

import { z } from 'zod';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';

export type DiscordIdentity = {
  id: string;
  username: string;
  displayName: string;
  avatarHash: string | null;
};

const DISCORD_API_ORIGIN = 'https://discord.com';
const DISCORD_AUTHORIZE_URL = `${DISCORD_API_ORIGIN}/oauth2/authorize`;
const DISCORD_TOKEN_URL = `${DISCORD_API_ORIGIN}/api/oauth2/token`;
const DISCORD_CURRENT_USER_URL = `${DISCORD_API_ORIGIN}/api/users/@me`;
const DISCORD_OAUTH_SCOPE = 'identify';
const DISCORD_OAUTH_SCOPE_SET_MAX_CHARS = 64;
const DISCORD_OAUTH_KNOWN_SCOPES: ReadonlySet<string> = new Set([
  DISCORD_OAUTH_SCOPE,
  'email',
  'guilds',
]);

const discordOAuthScopeSetSchema = z.string()
  .min(1)
  .max(DISCORD_OAUTH_SCOPE_SET_MAX_CHARS)
  .regex(/^[a-z]+(?: [a-z]+)*$/u)
  .transform((value) => value.split(' '))
  .refine((scopes) => {
    const scopeSet = new Set(scopes);
    return scopeSet.size === scopes.length
      && scopeSet.has(DISCORD_OAUTH_SCOPE)
      && scopes.every((scope) => DISCORD_OAUTH_KNOWN_SCOPES.has(scope));
  })
  .transform((scopes) => new Set(scopes));

const discordTokenResponseSchema = z.object({
  access_token: z.string().min(16).max(4096),
  token_type: z.string().refine((value) => value.toLowerCase() === 'bearer'),
  scope: discordOAuthScopeSetSchema,
});
const discordCurrentUserResponseSchema = z.object({
  id: z.string().regex(/^\d{1,32}$/u),
  username: z.string().min(1).max(80),
  global_name: z.string().max(100).nullable(),
  avatar: z.string().regex(/^(?:a_)?[a-f0-9]{1,128}$/u).nullable(),
});

export function createDiscordAuthorizeUrl(
  config: DiscordOAuthRuntimeConfig,
  input: { state: string; challenge: string },
): string {
  const url = new URL(DISCORD_AUTHORIZE_URL);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('scope', DISCORD_OAUTH_SCOPE);
  url.searchParams.set('redirect_uri', config.callbackUrl);
  url.searchParams.set('state', input.state);
  url.searchParams.set('code_challenge', input.challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  return url.toString();
}

type DiscordProviderRequest = 'code' | 'token' | 'user' | 'avatar';
type DiscordProviderReason = 'invalid_code' | 'status' | 'content_type' | 'schema' | 'timeout';

const DISCORD_REQUEST_TIMEOUT_MS = 8_000;

const MAX_PROVIDER_BODY_LENGTH = 4_096;

/**
 * The OAuth 2.0 token endpoint error codes (RFC 6749 section 5.2). Any other
 * `error` string a rejected response names is `other`, so a report carries a
 * bounded category and never a provider-chosen value.
 */
const DISCORD_OAUTH_ERROR_CATEGORIES = [
  'invalid_request',
  'invalid_client',
  'invalid_grant',
  'unauthorized_client',
  'unsupported_grant_type',
  'invalid_scope',
] as const;
type DiscordOAuthErrorCategory = typeof DISCORD_OAUTH_ERROR_CATEGORIES[number] | 'other';

const discordOAuthErrorBodySchema = z.object({ error: z.string() });

/**
 * The `error` code of a rejected token response, or undefined when the body
 * is not an OAuth error object. Only the code is read; `error_description`
 * stays in the body.
 */
function readDiscordOAuthErrorCategory(body: string): DiscordOAuthErrorCategory | undefined {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return undefined;
  }
  const parsed = discordOAuthErrorBodySchema.safeParse(value);
  if (!parsed.success) return undefined;
  return (DISCORD_OAUTH_ERROR_CATEGORIES as readonly string[]).includes(parsed.data.error)
    ? parsed.data.error as DiscordOAuthErrorCategory
    : 'other';
}

/** Keeps the shipped message while recording which provider step rejected the login. */
export class DiscordProviderError extends Error {
  readonly _tag = 'DiscordProviderError';
  readonly providerStatus?: number;
  /** Body of a rejected response. Accepted responses can carry tokens and are never kept. */
  readonly providerBody?: string;
  /** The OAuth error code of a rejected token response, bounded to the RFC 6749 codes. */
  readonly providerError?: DiscordOAuthErrorCategory;

  constructor(
    readonly request: DiscordProviderRequest,
    readonly reason: DiscordProviderReason,
    details: Readonly<{
      providerStatus?: number;
      providerBody?: string;
      providerError?: DiscordOAuthErrorCategory;
      cause?: unknown;
    }> = {},
  ) {
    super('Discord response failed', details.cause === undefined ? undefined : { cause: details.cause });
    this.name = 'DiscordProviderError';
    if (details.providerStatus !== undefined) this.providerStatus = details.providerStatus;
    if (details.providerBody !== undefined) this.providerBody = details.providerBody;
    if (details.providerError !== undefined) this.providerError = details.providerError;
  }
}

/**
 * A Discord request that outlasted its deadline. It stays a provider error of
 * that request, and carries the platform's `TimeoutError` name, which failure
 * reports record as the error type, as they did for `AbortSignal.timeout`.
 */
class DiscordRequestTimedOut extends DiscordProviderError {
  constructor(request: DiscordProviderRequest, options: ErrorOptions = {}) {
    super(request, 'timeout', options.cause === undefined ? {} : { cause: options.cause });
    this.name = 'TimeoutError';
  }
}

/**
 * One exchange with Discord under one deadline: the request and the reading
 * of its response together. Running out of time interrupts the exchange,
 * which aborts the request's signal, so a body that stalls after its headers
 * is cancelled too; it fails as DiscordRequestTimedOut. Any other failure is
 * raised as the request or `read` raised it.
 */
export function exchangeWithDiscord<Result>(
  request: DiscordProviderRequest,
  fetchImpl: typeof fetch,
  input: string,
  init: RequestInit,
  read: (response: Response) => Effect.Effect<Result, unknown>,
  { timeoutMs = DISCORD_REQUEST_TIMEOUT_MS }: Readonly<{ timeoutMs?: number }> = {},
): Effect.Effect<Result, unknown> {
  const exchange = Effect.suspend(() => {
    // One signal covers the request and its body, so an interruption mid-body aborts the download.
    const controller = new AbortController();
    return portStep(() => fetchImpl(input, { ...init, signal: controller.signal })).pipe(
      Effect.flatMap(read),
      Effect.onInterrupt(() => Effect.sync(() => { controller.abort(); })),
    );
  });
  return exchange.pipe(
    Effect.timeoutOrElse({
      duration: timeoutMs,
      orElse: () => Effect.fail(new DiscordRequestTimedOut(request)),
    }),
    Effect.withSpan(`auth.discord-${request}`),
  );
}

function rejectedResponse(response: Response, request: DiscordProviderRequest): Effect.Effect<DiscordProviderError> {
  return portStep(() => response.text()).pipe(
    Effect.map((body) => ({
      providerBody: body.length <= MAX_PROVIDER_BODY_LENGTH ? body : `${body.slice(0, MAX_PROVIDER_BODY_LENGTH)}…`,
      // Only the token endpoint answers with an OAuth error object.
      providerError: request === 'token' ? readDiscordOAuthErrorCategory(body) : undefined,
    })),
    // An unreadable body leaves the rejection without one; the status still records it.
    Effect.orElseSucceed(() => ({ providerBody: undefined, providerError: undefined })),
    Effect.map(({ providerBody, providerError }) => new DiscordProviderError(request, 'status', {
      providerStatus: response.status,
      providerBody,
      ...(providerError === undefined ? {} : { providerError }),
    })),
  );
}

function readJson(response: Response, request: DiscordProviderRequest): Effect.Effect<unknown, unknown> {
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/json')) {
    return Effect.fail(new DiscordProviderError(request, 'content_type', { providerStatus: response.status }));
  }
  return portStep(() => response.json() as Promise<unknown>);
}

export const exchangeDiscordCode = Effect.fn('auth.exchange-discord-code')(function* (
  config: DiscordOAuthRuntimeConfig,
  input: { code: string; verifier: string },
  fetchImpl: typeof fetch = fetch,
): Effect.fn.Return<DiscordIdentity, unknown> {
  if (!/^[A-Za-z0-9_-]{1,256}$/u.test(input.code)) {
    return yield* Effect.fail(new DiscordProviderError('code', 'invalid_code'));
  }
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: input.code,
    redirect_uri: config.callbackUrl,
    code_verifier: input.verifier,
  });
  const accessToken = yield* exchangeWithDiscord('token', fetchImpl, DISCORD_TOKEN_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
    cache: 'no-store',
  }, (tokenResponse) => Effect.gen(function* () {
    if (!tokenResponse.ok) return yield* Effect.fail(yield* rejectedResponse(tokenResponse, 'token'));
    const tokenBody = discordTokenResponseSchema.safeParse(yield* readJson(tokenResponse, 'token'));
    if (!tokenBody.success) {
      return yield* Effect.fail(new DiscordProviderError('token', 'schema', {
        providerStatus: tokenResponse.status,
        cause: tokenBody.error,
      }));
    }
    return tokenBody.data.access_token;
  }));

  const user = yield* exchangeWithDiscord('user', fetchImpl, DISCORD_CURRENT_USER_URL, {
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    cache: 'no-store',
  }, (userResponse) => Effect.gen(function* () {
    if (!userResponse.ok) return yield* Effect.fail(yield* rejectedResponse(userResponse, 'user'));
    const parsed = discordCurrentUserResponseSchema.safeParse(yield* readJson(userResponse, 'user'));
    if (!parsed.success) {
      return yield* Effect.fail(new DiscordProviderError('user', 'schema', {
        providerStatus: userResponse.status,
        cause: parsed.error,
      }));
    }
    return parsed.data;
  }));
  const displayName = user.global_name || user.username;
  return {
    id: user.id,
    username: user.username,
    displayName,
    avatarHash: user.avatar,
  };
});
