import 'server-only';

import { hkdfSync, randomBytes } from 'node:crypto';
import {
  boundDpopAttemptCodec,
  consumerPolicyIdSchema,
  dpopJwkThumbprintSchema,
  type BoundDpopAttemptEnvelope,
} from '@daoyuan/auth/contracts';
import { jwtVerify, SignJWT } from 'jose';
import { z } from 'zod';
import type { AuthEnvironment } from '@/modules/auth/session/server';
import type { ConsumerPolicy } from './consumer-policy';
import { getConsumerPolicy } from './consumer-policy';

export const DPOP_ACCESS_TOKEN_SCHEMA_VERSION = 1 as const;
const DPOP_ACCESS_TOKEN_TYPE = 'daoyuan-dpop-access+jwt';

type AccessTokenConfig = Readonly<{
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
}>;

type RandomBytes = (size: number) => Uint8Array;

const accessTokenPayloadSchema = z.strictObject({
  schemaVersion: z.literal(DPOP_ACCESS_TOKEN_SCHEMA_VERSION),
  iss: z.string(),
  aud: z.string(),
  sub: z.string().regex(/^[a-f0-9]{64}$/u),
  iat: z.number().int().nonnegative(),
  exp: z.number().int().positive(),
  jti: z.string().regex(/^[A-Za-z0-9_-]{32}$/u),
  consumerPolicyId: consumerPolicyIdSchema,
  scope: z.string(),
  cnf: z.strictObject({
    jkt: dpopJwkThumbprintSchema,
  }),
});

export type VerifiedDpopAccessToken = Readonly<{
  subject: string;
  jkt: string;
  policyId: z.infer<typeof consumerPolicyIdSchema>;
  tokenId: string;
  expiresAt: number;
}>;

function issuer(config: AccessTokenConfig): string {
  return `daoyuan:${config.environment}`;
}

function accessTokenKey(config: AccessTokenConfig): Uint8Array {
  return new Uint8Array(hkdfSync(
    'sha256',
    config.sessionSecret,
    Buffer.from('daoyuan-dpop-access-key:v1', 'utf8'),
    Buffer.from(`environment:${config.environment}`, 'utf8'),
    32,
  ));
}

export async function mintDpopConsumerAccessToken(
  attemptValue: BoundDpopAttemptEnvelope,
  subject: string,
  config: AccessTokenConfig,
  now = new Date(),
  getRandomBytes: RandomBytes = randomBytes,
): Promise<{ accessToken: string; expiresAt: string }> {
  const attempt = boundDpopAttemptCodec.decode(attemptValue);
  const policy = getConsumerPolicy(attempt.data.consumerPolicyId);
  const issuedAt = Math.floor(now.getTime() / 1_000);
  if (
    !Number.isSafeInteger(issuedAt)
    || issuedAt < 0
    || !/^[a-f0-9]{64}$/u.test(subject)
  ) throw new Error('DPoP access token unavailable');
  const expiresAt = issuedAt + policy.tokenTtlSeconds;
  const tokenId = Buffer.from(getRandomBytes(24)).toString('base64url');
  const payload = accessTokenPayloadSchema.parse({
    schemaVersion: DPOP_ACCESS_TOKEN_SCHEMA_VERSION,
    iss: issuer(config),
    aud: policy.audience,
    sub: subject,
    iat: issuedAt,
    exp: expiresAt,
    jti: tokenId,
    consumerPolicyId: policy.id,
    scope: policy.scope,
    cnf: { jkt: attempt.data.jkt },
  });
  const accessToken = await new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256', typ: DPOP_ACCESS_TOKEN_TYPE })
    .sign(accessTokenKey(config));
  return {
    accessToken,
    expiresAt: new Date(expiresAt * 1_000).toISOString(),
  };
}

export async function verifyDpopConsumerAccessToken(
  accessToken: string,
  policy: ConsumerPolicy,
  config: AccessTokenConfig,
  now = new Date(),
): Promise<VerifiedDpopAccessToken | null> {
  try {
    const verified = await jwtVerify(accessToken, accessTokenKey(config), {
      algorithms: ['HS256'],
      issuer: issuer(config),
      audience: policy.audience,
      currentDate: now,
      clockTolerance: 1,
    });
    if (
      verified.protectedHeader.typ !== DPOP_ACCESS_TOKEN_TYPE
      || verified.protectedHeader.alg !== 'HS256'
    ) return null;
    const parsed = accessTokenPayloadSchema.safeParse(verified.payload);
    if (!parsed.success) return null;
    const payload = parsed.data;
    const nowSeconds = Math.floor(now.getTime() / 1_000);
    if (
      payload.consumerPolicyId !== policy.id
      || payload.scope !== policy.scope
      || payload.aud !== policy.audience
      || payload.iss !== issuer(config)
      || payload.exp !== payload.iat + policy.tokenTtlSeconds
      || payload.iat > nowSeconds + 1
    ) return null;
    return {
      subject: payload.sub,
      jkt: payload.cnf.jkt,
      policyId: payload.consumerPolicyId,
      tokenId: payload.jti,
      expiresAt: payload.exp,
    };
  } catch {
    return null;
  }
}
