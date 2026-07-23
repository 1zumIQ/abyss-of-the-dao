import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';
import {
  consumerPolicyIdSchema,
  dpopJwkThumbprintSchema,
} from '@daoyuan/auth/contracts';
import {
  calculateJwkThumbprint,
  decodeProtectedHeader,
  importJWK,
  jwtVerify,
} from 'jose';
import { z } from 'zod';
import type { AuthEnvironment } from '@/modules/auth/session/server';
import { verifyDpopConsumerAccessToken } from './access-token';
import type { DpopSecurityRepository } from './dpop-security-repository';
import { matchConsumerPolicyResource } from './consumer-policy';

type DpopVerifierConfig = Readonly<{
  environment: AuthEnvironment;
  sessionSecret: Uint8Array;
}>;

export type DpopConsumerAuthentication =
  | {
      kind: 'authenticated';
      subject: string;
      policyId: z.infer<typeof consumerPolicyIdSchema>;
    }
  | { kind: 'unauthorized' }
  | { kind: 'rate-limited'; retryAfterSeconds: number }
  | { kind: 'unavailable' };

const publicP256JwkSchema = z.strictObject({
  kty: z.literal('EC'),
  crv: z.literal('P-256'),
  x: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
  y: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
});
const dpopProtectedHeaderSchema = z.strictObject({
  typ: z.literal('dpop+jwt'),
  alg: z.literal('ES256'),
  jwk: publicP256JwkSchema,
});
const dpopProofPayloadSchema = z.strictObject({
  jti: z.string().regex(/^[A-Za-z0-9_-]{22,128}$/u),
  htm: z.string().regex(/^[A-Z]+$/u),
  htu: z.string().url().max(2_048),
  iat: z.number().int().nonnegative(),
  ath: dpopJwkThumbprintSchema,
});

function sameDigest(left: string, right: string): boolean {
  if (
    !dpopJwkThumbprintSchema.safeParse(left).success
    || !dpopJwkThumbprintSchema.safeParse(right).success
  ) return false;
  return timingSafeEqual(Buffer.from(left, 'ascii'), Buffer.from(right, 'ascii'));
}

function readAuthorization(request: Request): {
  accessToken: string;
  proof: string;
} | null {
  const authorization = request.headers.get('authorization');
  const proof = request.headers.get('dpop');
  if (
    !authorization
    || !proof
    || authorization.includes(',')
    || proof.includes(',')
    || proof.length > 8_192
  ) return null;
  const match = /^DPoP ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/u.exec(
    authorization,
  );
  if (!match || match[1].length > 4_096) return null;
  return { accessToken: match[1], proof };
}

function requestHtu(request: Request): string | null {
  try {
    const url = new URL(request.url);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return `${url.origin}${url.pathname}`;
  } catch {
    return null;
  }
}

export async function authenticateDpopConsumerRequest(
  request: Request,
  config: DpopVerifierConfig,
  repository: DpopSecurityRepository,
  now = new Date(),
): Promise<DpopConsumerAuthentication> {
  let requestUrl: URL;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return { kind: 'unauthorized' };
  }
  const policy = matchConsumerPolicyResource(
    request.method,
    `${requestUrl.pathname}${requestUrl.search}`,
  );
  const authorization = readAuthorization(request);
  if (!policy || !authorization) return { kind: 'unauthorized' };

  const access = await verifyDpopConsumerAccessToken(
    authorization.accessToken,
    policy,
    config,
    now,
  );
  if (!access) return { kind: 'unauthorized' };

  try {
    const rawHeader: unknown = decodeProtectedHeader(authorization.proof);
    const header = dpopProtectedHeaderSchema.safeParse(rawHeader);
    if (!header.success) return { kind: 'unauthorized' };
    const publicKey = await importJWK(header.data.jwk, 'ES256');
    const verified = await jwtVerify(authorization.proof, publicKey, {
      algorithms: ['ES256'],
      currentDate: now,
    });
    const proof = dpopProofPayloadSchema.safeParse(verified.payload);
    const expectedHtu = requestHtu(request);
    if (!proof.success || !expectedHtu) return { kind: 'unauthorized' };

    const nowSeconds = Math.floor(now.getTime() / 1_000);
    const earliest = nowSeconds
      - policy.proofMaxAgeSeconds
      - policy.proofClockSkewSeconds;
    const latest = nowSeconds + policy.proofClockSkewSeconds;
    if (
      proof.data.htm !== request.method.toUpperCase()
      || proof.data.htu !== expectedHtu
      || proof.data.iat < earliest
      || proof.data.iat > latest
    ) return { kind: 'unauthorized' };

    const jkt = await calculateJwkThumbprint(header.data.jwk, 'sha256');
    const ath = createHash('sha256')
      .update(authorization.accessToken, 'ascii')
      .digest('base64url');
    if (!sameDigest(jkt, access.jkt) || !sameDigest(ath, proof.data.ath)) {
      return { kind: 'unauthorized' };
    }

    const replayTtlSeconds = policy.proofMaxAgeSeconds
      + 2 * policy.proofClockSkewSeconds
      + 1;
    let claimed: boolean;
    try {
      claimed = await repository.claimProof(
        policy.id,
        jkt,
        proof.data.jti,
        replayTtlSeconds,
      );
    } catch {
      return { kind: 'unavailable' };
    }
    if (!claimed) return { kind: 'unauthorized' };

    let rate;
    try {
      rate = await repository.consumeRequest(
        policy.id,
        access.subject,
        policy.rateLimit.maxRequests,
        policy.rateLimit.windowSeconds,
      );
    } catch {
      return { kind: 'unavailable' };
    }
    if (!rate.allowed) {
      return {
        kind: 'rate-limited',
        retryAfterSeconds: Math.max(1, rate.retryAfterSeconds),
      };
    }
    return {
      kind: 'authenticated',
      subject: access.subject,
      policyId: access.policyId,
    };
  } catch {
    return { kind: 'unauthorized' };
  }
}
