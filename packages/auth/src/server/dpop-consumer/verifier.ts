import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';
import {
  dpopCompactJwtSchema,
  dpopJwkThumbprintSchema,
} from '@daoyuan/auth/contracts';
import { isStrictEd25519PublicKey } from '@daoyuan/crypto/ed25519-keys';
import { decodeCanonicalBase64Url } from '@daoyuan/schema/base64';
import {
  calculateJwkThumbprint,
  decodeProtectedHeader,
  importJWK,
  jwtVerify,
} from 'jose';
import { z } from 'zod';
import type {
  DpopConsumerClockPort,
  DpopConsumerReplayPort,
} from './ports';
import {
  matchesDpopConsumerResource,
  type DpopConsumerPolicy,
} from './policy';
import {
  verifyDpopAccessToken,
  type DpopTokenKeyConfig,
} from './tokens';

const publicP256JwkSchema = z.strictObject({
  kty: z.literal('EC'),
  crv: z.literal('P-256'),
  x: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
  y: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
});
const publicEd25519JwkSchema = z.strictObject({
  kty: z.literal('OKP'),
  crv: z.literal('Ed25519'),
  x: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
});
// Each algorithm accepts exactly one key type, so a header can never confuse them. `EdDSA` is
// deliberately absent: RFC 9864 deprecates it, and only the fully specified name is shipped.
const dpopProtectedHeaderSchema = z.union([
  z.strictObject({
    typ: z.literal('dpop+jwt'),
    alg: z.literal('ES256'),
    jwk: publicP256JwkSchema,
  }),
  z.strictObject({
    typ: z.literal('dpop+jwt'),
    alg: z.literal('Ed25519'),
    jwk: publicEd25519JwkSchema,
  }),
]);
const dpopProofBasePayloadSchema = z.strictObject({
  jti: z.string().regex(/^[A-Za-z0-9_-]{22,128}$/u),
  htm: z.string().regex(/^[A-Z]+$/u),
  htu: z.string().url().max(2_048),
  iat: z.number().int().nonnegative(),
});
const dpopResourceProofPayloadSchema = dpopProofBasePayloadSchema.extend({
  ath: dpopJwkThumbprintSchema,
}).strict();
const dpopExchangeProofPayloadSchema = dpopProofBasePayloadSchema.strict();

export type DpopProofVerification =
  | Readonly<{ kind: 'verified'; jkt: string; proofId: string }>
  | Readonly<{ kind: 'invalid' }>
  | Readonly<{ kind: 'unavailable'; cause?: unknown }>;

export type DpopConsumerAuthentication =
  | Readonly<{
      kind: 'authenticated';
      subject: string;
      policyId: DpopConsumerPolicy['id'];
      tokenId: string;
      tokenExpiresAt: number;
    }>
  | Readonly<{ kind: 'unauthorized' }>
  | Readonly<{ kind: 'unavailable'; cause?: unknown }>;

function sameDigest(left: string, right: string): boolean {
  if (
    !dpopJwkThumbprintSchema.safeParse(left).success
    || !dpopJwkThumbprintSchema.safeParse(right).success
  ) return false;
  return timingSafeEqual(Buffer.from(left, 'ascii'), Buffer.from(right, 'ascii'));
}

function canonicalPublicOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    return (
      (url.protocol === 'https:' || url.protocol === 'http:')
      && url.username === ''
      && url.password === ''
      && url.pathname === '/'
      && url.search === ''
      && url.hash === ''
      && value === url.origin
    )
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

function readResourceAuthorization(request: Request): {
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
  const match = /^DPoP (.+)$/u.exec(authorization);
  if (!match || !dpopCompactJwtSchema.safeParse(match[1]).success) return null;
  return { accessToken: match[1], proof };
}

async function verifyProof(input: Readonly<{
  proof: string;
  method: string;
  expectedHtu: string;
  expectedJkt: string;
  expectedAth?: string;
  policy: DpopConsumerPolicy;
  replay: DpopConsumerReplayPort;
  clock: DpopConsumerClockPort;
}>): Promise<DpopProofVerification> {
  if (input.proof.length > 8_192) return { kind: 'invalid' };
  try {
    const rawHeader: unknown = decodeProtectedHeader(input.proof);
    const header = dpopProtectedHeaderSchema.safeParse(rawHeader);
    if (!header.success) return { kind: 'invalid' };
    // A proof by any key but the bound one is invalid whatever it signs, so it
    // never reaches key validation, import or signature verification.
    const jkt = await calculateJwkThumbprint(header.data.jwk, 'sha256');
    if (!sameDigest(jkt, input.expectedJkt)) return { kind: 'invalid' };
    if (header.data.jwk.kty === 'OKP') {
      const rawKey = decodeCanonicalBase64Url(header.data.jwk.x);
      if (rawKey === null) return { kind: 'invalid' };
      try {
        if (!await isStrictEd25519PublicKey(rawKey)) return { kind: 'invalid' };
      } catch (cause) {
        return { kind: 'unavailable', cause };
      }
    }
    const publicKey = await importJWK(header.data.jwk, header.data.alg);
    const now = input.clock.now();
    const verified = await jwtVerify(input.proof, publicKey, {
      algorithms: [header.data.alg],
      currentDate: now,
    });
    const proof = input.expectedAth === undefined
      ? dpopExchangeProofPayloadSchema.safeParse(verified.payload)
      : dpopResourceProofPayloadSchema.safeParse(verified.payload);
    if (!proof.success) return { kind: 'invalid' };
    const nowSeconds = Math.floor(now.getTime() / 1_000);
    const earliest = nowSeconds
      - input.policy.proofMaxAgeSeconds
      - input.policy.proofClockSkewSeconds;
    const latest = nowSeconds + input.policy.proofClockSkewSeconds;
    if (
      proof.data.htm !== input.method.toUpperCase()
      || proof.data.htu !== input.expectedHtu
      || proof.data.iat < earliest
      || proof.data.iat > latest
    ) return { kind: 'invalid' };

    if (
      input.expectedAth !== undefined
      && (
        !('ath' in proof.data)
        || typeof proof.data.ath !== 'string'
        || !sameDigest(proof.data.ath, input.expectedAth)
      )
    ) return { kind: 'invalid' };

    let claimed: boolean;
    try {
      claimed = await input.replay.claimProof({
        policyId: input.policy.id,
        jkt,
        proofId: proof.data.jti,
        ttlSeconds: input.policy.proofReplayTtlSeconds,
      });
    } catch (cause) {
      return { kind: 'unavailable', cause };
    }
    return claimed
      ? { kind: 'verified', jkt, proofId: proof.data.jti }
      : { kind: 'invalid' };
  } catch {
    return { kind: 'invalid' };
  }
}

export async function verifyDpopGrantExchangeProof(input: Readonly<{
  proof: string;
  requestUrl: string;
  expectedJkt: string;
  publicOrigin: string;
  policy: DpopConsumerPolicy;
  replay: DpopConsumerReplayPort;
  clock: DpopConsumerClockPort;
}>): Promise<DpopProofVerification> {
  const origin = canonicalPublicOrigin(input.publicOrigin);
  let url: URL;
  try {
    url = new URL(input.requestUrl);
  } catch {
    return { kind: 'invalid' };
  }
  if (
    !origin
    || (url.protocol !== 'https:' && url.protocol !== 'http:')
    || url.pathname !== '/api/auth/dpop/token'
    || url.search !== ''
    || url.hash !== ''
  ) return { kind: 'invalid' };
  return verifyProof({
    proof: input.proof,
    method: 'POST',
    expectedHtu: `${origin}/api/auth/dpop/token`,
    expectedJkt: input.expectedJkt,
    policy: input.policy,
    replay: input.replay,
    clock: input.clock,
  });
}

export async function authenticateDpopConsumerRequest(
  request: Request,
  input: Readonly<{
    policy: DpopConsumerPolicy;
    tokenConfig: DpopTokenKeyConfig;
    publicOrigin: string;
    replay: DpopConsumerReplayPort;
    clock: DpopConsumerClockPort;
  }>,
): Promise<DpopConsumerAuthentication> {
  const origin = canonicalPublicOrigin(input.publicOrigin);
  let requestUrl: URL;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return { kind: 'unauthorized' };
  }
  if (
    !origin
    || (requestUrl.protocol !== 'https:' && requestUrl.protocol !== 'http:')
    || !matchesDpopConsumerResource(
      input.policy,
      request.method,
      `${requestUrl.pathname}${requestUrl.search}`,
    )
  ) return { kind: 'unauthorized' };
  const authorization = readResourceAuthorization(request);
  if (!authorization) return { kind: 'unauthorized' };

  const access = await verifyDpopAccessToken(
    authorization.accessToken,
    input.policy,
    input.tokenConfig,
    input.clock,
  );
  if (!access) return { kind: 'unauthorized' };
  const ath = createHash('sha256')
    .update(authorization.accessToken, 'ascii')
    .digest('base64url');
  const proof = await verifyProof({
    proof: authorization.proof,
    method: request.method,
    expectedHtu: `${origin}${requestUrl.pathname}`,
    expectedJkt: access.jkt,
    expectedAth: ath,
    policy: input.policy,
    replay: input.replay,
    clock: input.clock,
  });
  if (proof.kind !== 'verified') return proof.kind === 'unavailable'
    ? { kind: 'unavailable', cause: proof.cause }
    : { kind: 'unauthorized' };
  return {
    kind: 'authenticated',
    subject: access.subject,
    policyId: access.policyId,
    tokenId: access.tokenId,
    tokenExpiresAt: access.expiresAt,
  };
}
