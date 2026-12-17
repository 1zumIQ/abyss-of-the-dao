import 'server-only';

import { hkdfSync } from 'node:crypto';
import {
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
import type { AuthEnvironment, AuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { runtimeEnvironmentSchema } from '@daoyuan/schema/runtime-environment';
import { jwtVerify } from 'jose';
import { z } from 'zod';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import type { DpopConsumerClockPort } from './ports';
import type { DpopConsumerPolicy } from './policy';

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
export type VerifiedDpopAccessToken = Omit<VerifiedDpopGrant, 'consumerPolicyIds'> & Readonly<{
  policyId: ConsumerPolicyId;
  tokenId: DpopAccessTokenClaims['jti'];
}>;

export function dpopTokenIssuer(environment: AuthEnvironment): string {
  return `daoyuan:${runtimeEnvironmentSchema.parse(environment)}`;
}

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
    iss: dpopTokenIssuer(input.config.environment),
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
    iss: dpopTokenIssuer(input.config.environment),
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

export const verifyDpopGrant = Effect.fn('auth.verify-dpop-grant')(function* (
  grant: string,
  config: DpopTokenKeyConfig,
  clock: DpopConsumerClockPort,
): Effect.fn.Return<VerifiedDpopGrant | null> {
  const now = clock.now();
  const verified = yield* portStep(() => jwtVerify(grant, deriveDpopGrantKey(config), {
    algorithms: ['HS256'],
    issuer: dpopTokenIssuer(config.environment),
    audience: DPOP_GRANT_AUDIENCE,
    currentDate: now,
    clockTolerance: 1,
  })).pipe(
    // A grant that fails verification is no grant; the caller answers it as unauthorized.
    Effect.orElseSucceed(() => null),
  );
  if (verified === null) return null;
  if (!dpopGrantHeaderSchema.safeParse(verified.protectedHeader).success) return null;
  const parsed = dpopGrantClaimsSchema.safeParse(verified.payload);
  if (!parsed.success) return null;
  const payload = parsed.data;
  const nowSeconds = Math.floor(now.getTime() / 1_000);
  if (payload.iss !== dpopTokenIssuer(config.environment) || payload.iat > nowSeconds + 1) return null;
  const metadata = dpopGrantMetadata(payload);
  return metadata && Object.freeze({ subject: payload.sub, ...metadata });
});

export const verifyDpopAccessToken = Effect.fn('auth.verify-dpop-access-token')(function* (
  accessToken: string,
  policy: DpopConsumerPolicy,
  config: DpopTokenKeyConfig,
  clock: DpopConsumerClockPort,
): Effect.fn.Return<VerifiedDpopAccessToken | null> {
  const now = clock.now();
  const verified = yield* portStep(() => jwtVerify(
    accessToken,
    deriveDpopAccessTokenKey(config),
    {
      algorithms: ['HS256'],
      issuer: dpopTokenIssuer(config.environment),
      audience: policy.audience,
      currentDate: now,
      clockTolerance: 1,
    },
  )).pipe(
    // A token that fails verification is no token; the caller answers it as unauthorized.
    Effect.orElseSucceed(() => null),
  );
  if (verified === null) return null;
  if (!dpopAccessTokenHeaderSchema.safeParse(verified.protectedHeader).success) {
    return null;
  }
  const parsed = dpopAccessTokenClaimsSchema.safeParse(verified.payload);
  if (!parsed.success) return null;
  const payload = parsed.data;
  const nowSeconds = Math.floor(now.getTime() / 1_000);
  if (
    payload.iss !== dpopTokenIssuer(config.environment)
    || payload.consumerPolicyId !== policy.id
    || payload.aud !== policy.audience
    || payload.scope !== policy.scope
    || payload.exp !== payload.iat + policy.tokenTtlSeconds
    || payload.iat > nowSeconds + 1
  ) return null;
  return Object.freeze({
    subject: payload.sub,
    jkt: payload.cnf.jkt,
    policyId: payload.consumerPolicyId,
    legalVersion: payload.legalVersion,
    tokenId: payload.jti,
    issuedAt: payload.iat,
    expiresAt: payload.exp,
  });
});
