import 'server-only';

import { hkdfSync } from 'node:crypto';
import {
  authTokenIssuer,
  consumerPolicyIdSchema,
  dpopGrantClaimsSchema,
  dpopGrantHeaderSchema,
  dpopGrantMetadata,
  type DpopGrantMetadata,
  DPOP_GRANT_AUDIENCE,
  DPOP_GRANT_SCHEMA_VERSION,
  type ConsumerPolicyId,
  type DaoyuanWikiLegalVersion,
  DPOP_GRANT_TTL_SECONDS,
} from '@daoyuan/auth/contracts';
import type { AuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { runtimeEnvironmentSchema } from '@daoyuan/schema/runtime-environment';
import { jwtVerify, type JWTVerifyResult } from 'jose';
import * as z from 'zod';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import type { DpopConsumerClockPort } from './ports';
import type { DpopConsumerPolicy } from './policy';
import { readTokenRejection } from '../../token-rejection';
import {
  DpopRejected,
  DpopServiceUnavailable,
  reject,
  settleRejection,
  type DpopRejection,
} from './rejection';

export const DPOP_ACCESS_TOKEN_SCHEMA_VERSION = 2 as const;
export const DPOP_ACCESS_TOKEN_TYPE = 'daoyuan-dpop-access+jwt' as const;
export const DPOP_GRANT_KEY_SALT = 'daoyuan-dpop-grant-key:v2' as const;
export const DPOP_ACCESS_TOKEN_KEY_SALT = 'daoyuan-dpop-access-key:v2' as const;

const accessTokenIdSchema = z.string().regex(/^[A-Za-z0-9_-]{32}$/u);
const dpopAccessTokenHeaderSchema = z.strictObject({
  alg: z.literal('HS256'),
  typ: z.literal(DPOP_ACCESS_TOKEN_TYPE),
});
export const dpopAccessTokenClaimsSchema = z.strictObject({
  schemaVersion: z.literal(DPOP_ACCESS_TOKEN_SCHEMA_VERSION),
  iss: dpopGrantClaimsSchema.shape.iss,
  aud: z.string(),
  sub: dpopGrantClaimsSchema.shape.sub,
  iat: dpopGrantClaimsSchema.shape.iat,
  exp: dpopGrantClaimsSchema.shape.exp,
  legalVersion: dpopGrantClaimsSchema.shape.legalVersion,
  jti: accessTokenIdSchema,
  consumerPolicyId: consumerPolicyIdSchema,
  scope: z.string(),
  cnf: dpopGrantClaimsSchema.shape.cnf,
});

export type DpopGrantClaims = z.infer<typeof dpopGrantClaimsSchema>;
export type DpopAccessTokenClaims = z.infer<typeof dpopAccessTokenClaimsSchema>;

export type DpopTokenKeyConfig = Pick<AuthSessionRuntimeConfig, 'environment' | 'sessionSecret'>;

export type VerifiedDpopGrant = DpopGrantMetadata & Readonly<{ subject: DpopGrantClaims['sub'] }>;
/** The account and key an accepted token stands for; the verifier has checked every other claim. */
type VerifiedDpopAccessToken = Pick<VerifiedDpopGrant, 'subject' | 'jkt'>;

/**
 * Keys derived from each session secret by salt and environment. A secret is
 * immutable process configuration read on every token verification, so HKDF
 * runs once per secret, salt and environment.
 */
const derivedTokenKeys = new WeakMap<Uint8Array, Map<string, Uint8Array>>();

function deriveDpopTokenKey(
  config: DpopTokenKeyConfig,
  salt: string,
): Uint8Array {
  const cacheKey = `${salt}\0${config.environment}`;
  const cached = ArrayBuffer.isView(config.sessionSecret)
    ? derivedTokenKeys.get(config.sessionSecret)?.get(cacheKey)
    : undefined;
  // Only a secret of the right length and a valid environment ever derived a key.
  if (cached) return new Uint8Array(cached);

  runtimeEnvironmentSchema.parse(config.environment);
  if (
    !ArrayBuffer.isView(config.sessionSecret)
    || config.sessionSecret.byteLength !== 32
  ) {
    throw new Error('DPoP signing key unavailable');
  }
  const sessionSecret = new Uint8Array(
    config.sessionSecret.buffer,
    config.sessionSecret.byteOffset,
    config.sessionSecret.byteLength,
  );
  const key = new Uint8Array(hkdfSync(
    'sha256',
    sessionSecret,
    Buffer.from(salt, 'utf8'),
    Buffer.from(`environment:${config.environment}`, 'utf8'),
    32,
  ));
  let keys = derivedTokenKeys.get(config.sessionSecret);
  if (!keys) {
    keys = new Map();
    derivedTokenKeys.set(config.sessionSecret, keys);
  }
  // Callers receive copies, so none can change the cached key.
  keys.set(cacheKey, Uint8Array.from(key));
  return key;
}

export function deriveDpopGrantKey(config: DpopTokenKeyConfig): Uint8Array {
  return deriveDpopTokenKey(config, DPOP_GRANT_KEY_SALT);
}

export function deriveDpopAccessTokenKey(config: DpopTokenKeyConfig): Uint8Array {
  return deriveDpopTokenKey(config, DPOP_ACCESS_TOKEN_KEY_SALT);
}

function issuedAtSeconds(now: Date): number {
  const issuedAt = Math.floor(now.getTime() / 1_000);
  if (!Number.isSafeInteger(issuedAt) || issuedAt < 0) {
    throw new Error('DPoP token unavailable');
  }
  return issuedAt;
}

export function createDpopGrantClaims(input: Readonly<{
  subject: string;
  jkt: string;
  consumerPolicyIds: readonly ConsumerPolicyId[];
  legalVersion: DaoyuanWikiLegalVersion;
  config: DpopTokenKeyConfig;
  now: Date;
}>): DpopGrantClaims {
  const issuedAt = issuedAtSeconds(input.now);
  return dpopGrantClaimsSchema.parse({
    schemaVersion: DPOP_GRANT_SCHEMA_VERSION,
    iss: authTokenIssuer(input.config.environment),
    aud: DPOP_GRANT_AUDIENCE,
    sub: input.subject,
    iat: issuedAt,
    exp: issuedAt + DPOP_GRANT_TTL_SECONDS,
    legalVersion: input.legalVersion,
    consumerPolicyIds: [...new Set(input.consumerPolicyIds)].sort(),
    cnf: { jkt: input.jkt },
  });
}

export function createDpopAccessTokenClaims(input: Readonly<{
  subject: string;
  jkt: string;
  tokenId: string;
  legalVersion: DaoyuanWikiLegalVersion;
  policy: DpopConsumerPolicy;
  config: DpopTokenKeyConfig;
  now: Date;
}>): DpopAccessTokenClaims {
  const issuedAt = issuedAtSeconds(input.now);
  return dpopAccessTokenClaimsSchema.parse({
    schemaVersion: DPOP_ACCESS_TOKEN_SCHEMA_VERSION,
    iss: authTokenIssuer(input.config.environment),
    aud: input.policy.audience,
    sub: input.subject,
    iat: issuedAt,
    exp: issuedAt + input.policy.tokenTtlSeconds,
    legalVersion: input.legalVersion,
    jti: input.tokenId,
    consumerPolicyId: input.policy.id,
    scope: input.policy.scope,
    cnf: { jkt: input.jkt },
  });
}

/** The claims of a token this server signed for `audience`, or why the token is not one. */
const verifySignedToken = Effect.fn('auth.verify-signed-token')(function* (
  kind: 'grant' | 'access-token',
  token: string,
  salt: string,
  audience: string,
  config: DpopTokenKeyConfig,
  now: Date,
): Effect.fn.Return<JWTVerifyResult, DpopRejected | DpopServiceUnavailable> {
  // The key comes from this server's own secret, so its failure is never the token's.
  const key = yield* Effect.try({
    try: () => deriveDpopTokenKey(config, salt),
    catch: (cause) => DpopServiceUnavailable.key('auth-token-key', cause),
  });
  return yield* portStep(() => jwtVerify(token, key, {
    algorithms: ['HS256'],
    issuer: authTokenIssuer(config.environment),
    audience,
    currentDate: now,
    clockTolerance: 1,
  })).pipe(Effect.mapError((raised) => {
    const rejection = readTokenRejection(raised);
    return rejection === undefined
      ? DpopServiceUnavailable.key('auth-token-key', raised)
      : new DpopRejected({ reason: `${kind}-${rejection}` });
  }));
});

const verifyGrant = Effect.fn('auth.verify-dpop-grant')(function* (
  grant: string,
  config: DpopTokenKeyConfig,
  clock: DpopConsumerClockPort,
): Effect.fn.Return<VerifiedDpopGrant, DpopRejected | DpopServiceUnavailable> {
  const now = clock.now();
  const verified = yield* verifySignedToken('grant', grant, DPOP_GRANT_KEY_SALT, DPOP_GRANT_AUDIENCE, config, now);
  if (!dpopGrantHeaderSchema.safeParse(verified.protectedHeader).success) return yield* reject('grant-malformed');
  const parsed = dpopGrantClaimsSchema.safeParse(verified.payload);
  if (!parsed.success) return yield* reject('grant-claims');
  const payload = parsed.data;
  const nowSeconds = Math.floor(now.getTime() / 1_000);
  const metadata = dpopGrantMetadata(payload);
  if (
    payload.iss !== authTokenIssuer(config.environment)
    || payload.iat > nowSeconds + 1
    || metadata === null
  ) return yield* reject('grant-claims');
  return Object.freeze({ subject: payload.sub, ...metadata });
});

/** The grant's account, key and consumers, or why it is not a grant of this server. */
export function verifyDpopGrant(
  grant: string,
  config: DpopTokenKeyConfig,
  clock: DpopConsumerClockPort,
): Effect.Effect<Readonly<{ kind: 'verified'; grant: VerifiedDpopGrant }> | DpopRejection, DpopServiceUnavailable> {
  return settleRejection('dpop_grant_verification', verifyGrant(grant, config, clock).pipe(
    Effect.map((verified) => ({ kind: 'verified', grant: verified }) as const),
  ));
}

export const verifyDpopAccessToken = Effect.fn('auth.verify-dpop-access-token')(function* (
  accessToken: string,
  policy: DpopConsumerPolicy,
  config: DpopTokenKeyConfig,
  clock: DpopConsumerClockPort,
): Effect.fn.Return<VerifiedDpopAccessToken, DpopRejected | DpopServiceUnavailable> {
  const now = clock.now();
  const verified = yield* verifySignedToken(
    'access-token', accessToken, DPOP_ACCESS_TOKEN_KEY_SALT, policy.audience, config, now,
  );
  if (!dpopAccessTokenHeaderSchema.safeParse(verified.protectedHeader).success) {
    return yield* reject('access-token-malformed');
  }
  const parsed = dpopAccessTokenClaimsSchema.safeParse(verified.payload);
  if (!parsed.success) return yield* reject('access-token-claims');
  const payload = parsed.data;
  const nowSeconds = Math.floor(now.getTime() / 1_000);
  if (
    payload.iss !== authTokenIssuer(config.environment)
    || payload.consumerPolicyId !== policy.id
    || payload.aud !== policy.audience
    || payload.scope !== policy.scope
    || payload.exp !== payload.iat + policy.tokenTtlSeconds
    || payload.iat > nowSeconds + 1
  ) return yield* reject('access-token-claims');
  return Object.freeze({
    subject: payload.sub,
    jkt: payload.cnf.jkt,
  });
});
