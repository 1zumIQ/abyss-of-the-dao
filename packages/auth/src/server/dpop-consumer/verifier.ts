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
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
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

type ProofInput = Readonly<{
  proof: string;
  method: string;
  expectedHtu: string;
  expectedJkt: string;
  expectedAth?: string;
  policy: DpopConsumerPolicy;
  replay: DpopConsumerReplayPort;
  clock: DpopConsumerClockPort;
}>;

const INVALID_PROOF = { kind: 'invalid' } as const satisfies DpopProofVerification;

/** A step whose failure leaves the proof's validity unknown: key validation or the replay store. */
class ProofUnavailable {
  constructor(readonly cause: unknown) {}
}

const verifyProof = Effect.fn('auth.verify-proof')(function* (input: ProofInput): Effect.fn.Return<DpopProofVerification> {
  if (input.proof.length > 8_192) return INVALID_PROOF;
  return yield* checkProof(input).pipe(
    // A proof that cannot be decoded, imported or verified is invalid; only an
    // unavailable dependency leaves its validity open.
    Effect.catch((failure) => Effect.succeed<DpopProofVerification>(
      failure instanceof ProofUnavailable ? { kind: 'unavailable', cause: failure.cause } : INVALID_PROOF,
    )),
  );
});

function checkProof(input: ProofInput): Effect.Effect<DpopProofVerification, unknown> {
  return Effect.gen(function* () {
    const rawHeader: unknown = yield* Effect.try({ try: () => decodeProtectedHeader(input.proof), catch: (cause) => cause });
    const header = dpopProtectedHeaderSchema.safeParse(rawHeader);
    if (!header.success) return INVALID_PROOF;
    const { jwk, alg } = header.data;
    // A proof by any key but the bound one is invalid whatever it signs, so it
    // never reaches key validation, import or signature verification.
    const jkt = yield* portStep(() => calculateJwkThumbprint(jwk, 'sha256'));
    if (!sameDigest(jkt, input.expectedJkt)) return INVALID_PROOF;
    if (jwk.kty === 'OKP') {
      const rawKey = decodeCanonicalBase64Url(jwk.x);
      if (rawKey === null) return INVALID_PROOF;
      const strict = yield* isStrictEd25519PublicKey(rawKey).pipe(
        Effect.mapError((cause) => new ProofUnavailable(cause)),
      );
      if (!strict) return INVALID_PROOF;
    }
    const publicKey = yield* portStep(() => importJWK(jwk, alg));
    const now = input.clock.now();
    const verified = yield* portStep(() => jwtVerify(input.proof, publicKey, {
      algorithms: [alg],
      currentDate: now,
    }));
    const proof = input.expectedAth === undefined
      ? dpopExchangeProofPayloadSchema.safeParse(verified.payload)
      : dpopResourceProofPayloadSchema.safeParse(verified.payload);
    if (!proof.success) return INVALID_PROOF;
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
    ) return INVALID_PROOF;

    if (
      input.expectedAth !== undefined
      && (
        !('ath' in proof.data)
        || typeof proof.data.ath !== 'string'
        || !sameDigest(proof.data.ath, input.expectedAth)
      )
    ) return INVALID_PROOF;

    const proofId = proof.data.jti;
    const claimed = yield* portStep(() => input.replay.claimProof({
      policyId: input.policy.id,
      jkt,
      proofId,
      ttlSeconds: input.policy.proofReplayTtlSeconds,
    })).pipe(Effect.mapError((cause) => new ProofUnavailable(cause)));
    return claimed
      ? { kind: 'verified', jkt, proofId }
      : INVALID_PROOF;
  });
}

export const verifyDpopGrantExchangeProof = Effect.fn('auth.verify-dpop-grant-exchange-proof')(function* (input: Readonly<{
  proof: string;
  requestUrl: string;
  expectedJkt: string;
  publicOrigin: string;
  policy: DpopConsumerPolicy;
  replay: DpopConsumerReplayPort;
  clock: DpopConsumerClockPort;
}>): Effect.fn.Return<DpopProofVerification, unknown> {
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
  return yield* verifyProof({
    proof: input.proof,
    method: 'POST',
    expectedHtu: `${origin}/api/auth/dpop/token`,
    expectedJkt: input.expectedJkt,
    policy: input.policy,
    replay: input.replay,
    clock: input.clock,
  });
});

export const authenticateDpopConsumerRequest = Effect.fn('auth.authenticate-dpop-consumer-request')(function* (
  request: Request,
  input: Readonly<{
    policy: DpopConsumerPolicy;
    tokenConfig: DpopTokenKeyConfig;
    publicOrigin: string;
    replay: DpopConsumerReplayPort;
    clock: DpopConsumerClockPort;
  }>,
): Effect.fn.Return<DpopConsumerAuthentication, unknown> {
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

  const access = yield* verifyDpopAccessToken(
    authorization.accessToken,
    input.policy,
    input.tokenConfig,
    input.clock,
  );
  if (!access) return { kind: 'unauthorized' };
  const ath = createHash('sha256')
    .update(authorization.accessToken, 'ascii')
    .digest('base64url');
  const proof = yield* verifyProof({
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
});
