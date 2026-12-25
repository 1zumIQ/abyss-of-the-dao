import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';
import {
  dpopCompactJwtSchema,
  dpopJwkThumbprintSchema,
  dpopProofIdSchema,
  isDpopConsumerRequest,
  publicEd25519JwkSchema,
  publicP256JwkSchema,
} from '@daoyuan/auth/contracts';
import { isStrictEd25519PublicKey } from '@daoyuan/crypto/ed25519-keys';
import { exceptionName } from '@daoyuan/crypto/errors';
import { decodeCanonicalBase64Url } from '@daoyuan/schema/base64';
import {
  calculateJwkThumbprint,
  decodeProtectedHeader,
  importJWK,
  jwtVerify,
} from 'jose';
import * as z from 'zod';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import type {
  DpopConsumerClockPort,
  DpopConsumerReplayPort,
} from './ports';
import type { DpopConsumerPolicy } from './policy';
import { readTokenRejection } from '../../token-rejection';
import {
  DpopRejected,
  DpopServiceUnavailable,
  reject,
  settleRejection,
  type DpopRejection,
  type DpopRejectionReason,
} from './rejection';
import {
  verifyDpopAccessToken,
  type DpopTokenKeyConfig,
} from './tokens';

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
  jti: dpopProofIdSchema,
  htm: z.string().regex(/^[A-Z]+$/u),
  htu: z.string().url().max(2_048),
  iat: z.number().int().nonnegative(),
});
const dpopResourceProofPayloadSchema = dpopProofBasePayloadSchema.extend({
  ath: dpopJwkThumbprintSchema,
}).strict();
const dpopExchangeProofPayloadSchema = dpopProofBasePayloadSchema.strict();

export type DpopConsumerAuthentication =
  | Readonly<{ kind: 'authenticated'; subject: string }>
  /** Every rejection is answered with the same 401; `reason` stays on the server. */
  | Readonly<{ kind: 'unauthorized'; reason: DpopRejectionReason }>
  | Readonly<{ kind: 'unavailable'; cause: DpopServiceUnavailable }>;

function sameDigest(left: string, right: string): boolean {
  if (
    !dpopJwkThumbprintSchema.safeParse(left).success
    || !dpopJwkThumbprintSchema.safeParse(right).success
  ) return false;
  return timingSafeEqual(Buffer.from(left, 'ascii'), Buffer.from(right, 'ascii'));
}

/** The request's one bounded DPoP proof, or null. Nothing decodes a longer one. */
export function readDpopProofHeader(request: Request): string | null {
  const proof = request.headers.get('dpop');
  return proof && proof.length <= 8_192 && !proof.includes(',') ? proof : null;
}

function readResourceAuthorization(request: Request): {
  accessToken: string;
  proof: string;
} | null {
  const authorization = request.headers.get('authorization');
  const proof = readDpopProofHeader(request);
  if (!authorization || !proof || authorization.includes(',')) return null;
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

function readProofHeader(proof: string): z.infer<typeof dpopProtectedHeaderSchema> | null {
  try {
    return dpopProtectedHeaderSchema.safeParse(decodeProtectedHeader(proof)).data ?? null;
  } catch {
    // Decoding reads only the proof, so whatever it raises is the proof's fault.
    return null;
  }
}

type VerificationFailure = DpopRejected | DpopServiceUnavailable;

const verifyProof = Effect.fn('auth.verify-proof')(function* (input: ProofInput): Effect.fn.Return<void, VerificationFailure> {
  const header = readProofHeader(input.proof);
  if (header === null) return yield* reject('proof-malformed');
  const { jwk, alg } = header;
  // A proof by any key but the bound one is invalid whatever it signs, so it
  // never reaches key validation, import or signature verification.
  const jkt = yield* portStep(() => calculateJwkThumbprint(jwk, 'sha256')).pipe(
    Effect.mapError((cause) => DpopServiceUnavailable.key('auth-proof-key', cause)),
  );
  if (!sameDigest(jkt, input.expectedJkt)) return yield* reject('proof-key-mismatch');
  if (jwk.kty === 'OKP') {
    const rawKey = decodeCanonicalBase64Url(jwk.x);
    if (rawKey === null) return yield* reject('proof-key-invalid');
    const strict = yield* isStrictEd25519PublicKey(rawKey).pipe(
      Effect.mapError((cause) => DpopServiceUnavailable.key('auth-proof-key', cause)),
    );
    if (!strict) return yield* reject('proof-key-invalid');
  }
  const publicKey = yield* portStep(() => importJWK(jwk, alg)).pipe(
    // The client chose this key: Web Crypto refuses coordinates that are not on
    // the curve. Only an algorithm this runtime lacks is the server's fault.
    Effect.mapError((cause) => (exceptionName(cause) === 'NotSupportedError'
      ? DpopServiceUnavailable.key('auth-proof-key', cause)
      : new DpopRejected({ reason: 'proof-key-invalid' }))),
  );
  const now = input.clock.now();
  const verified = yield* portStep(() => jwtVerify(input.proof, publicKey, {
    algorithms: [alg],
    currentDate: now,
  })).pipe(Effect.mapError((raised) => {
    const rejection = readTokenRejection(raised);
    return rejection === undefined
      ? DpopServiceUnavailable.key('auth-proof-key', raised)
      : new DpopRejected({ reason: `proof-${rejection}` });
  }));
  const proof = input.expectedAth === undefined
    ? dpopExchangeProofPayloadSchema.safeParse(verified.payload)
    : dpopResourceProofPayloadSchema.safeParse(verified.payload);
  if (!proof.success) return yield* reject('proof-claims');
  if (proof.data.htm !== input.method.toUpperCase()) return yield* reject('proof-method');
  if (proof.data.htu !== input.expectedHtu) return yield* reject('proof-url');
  const nowSeconds = Math.floor(now.getTime() / 1_000);
  const earliest = nowSeconds
    - input.policy.proofMaxAgeSeconds
    - input.policy.proofClockSkewSeconds;
  const latest = nowSeconds + input.policy.proofClockSkewSeconds;
  if (proof.data.iat < earliest || proof.data.iat > latest) return yield* reject('proof-stale');
  if (
    input.expectedAth !== undefined
    && (
      !('ath' in proof.data)
      || typeof proof.data.ath !== 'string'
      || !sameDigest(proof.data.ath, input.expectedAth)
    )
  ) return yield* reject('proof-token-hash');

  const proofId = proof.data.jti;
  const claimed = yield* portStep(() => input.replay.claimProof({
    policyId: input.policy.id,
    jkt,
    proofId,
    ttlSeconds: input.policy.proofReplayTtlSeconds,
  })).pipe(Effect.mapError((cause) => DpopServiceUnavailable.replayStore(cause)));
  if (!claimed) return yield* reject('proof-replayed');
});

/** The request's URL, when it is one an HTTP server can be asked for. */
function httpUrl(value: string): URL | null {
  const url = URL.parse(value);
  return url?.protocol === 'https:' || url?.protocol === 'http:' ? url : null;
}

const verifyGrantExchangeProof = Effect.fn('auth.verify-dpop-grant-exchange-proof')(function* (input: Readonly<{
  proof: string;
  requestUrl: string;
  expectedJkt: string;
  publicOrigin: string;
  policy: DpopConsumerPolicy;
  replay: DpopConsumerReplayPort;
  clock: DpopConsumerClockPort;
}>): Effect.fn.Return<void, VerificationFailure> {
  const url = httpUrl(input.requestUrl);
  if (
    url === null
    || url.pathname !== '/api/auth/dpop/token'
    || url.search !== ''
    || url.hash !== ''
  ) return yield* reject('request-not-allowed');
  yield* verifyProof({
    proof: input.proof,
    method: 'POST',
    expectedHtu: `${input.publicOrigin}/api/auth/dpop/token`,
    expectedJkt: input.expectedJkt,
    policy: input.policy,
    replay: input.replay,
    clock: input.clock,
  });
});

/** Whether the proof shows possession of the grant's key for this one exchange. */
export function verifyDpopGrantExchangeProof(
  input: Parameters<typeof verifyGrantExchangeProof>[0],
): Effect.Effect<Readonly<{ kind: 'verified' }> | DpopRejection, DpopServiceUnavailable> {
  return settleRejection('dpop_exchange_proof_verification', Effect.as(
    verifyGrantExchangeProof(input), { kind: 'verified' } as const,
  ));
}

type ConsumerRequestInput = Readonly<{
  policy: DpopConsumerPolicy;
  tokenConfig: DpopTokenKeyConfig;
  publicOrigin: string;
  replay: DpopConsumerReplayPort;
  clock: DpopConsumerClockPort;
}>;

const authenticateRequest = Effect.fn('auth.authenticate-dpop-consumer-request')(function* (
  request: Request,
  input: ConsumerRequestInput,
): Effect.fn.Return<Extract<DpopConsumerAuthentication, { kind: 'authenticated' }>, VerificationFailure> {
  const requestUrl = httpUrl(request.url);
  if (
    requestUrl === null
    || !isDpopConsumerRequest(
      input.policy.id,
      request.method,
      `${requestUrl.pathname}${requestUrl.search}`,
    )
  ) return yield* reject('request-not-allowed');
  const authorization = readResourceAuthorization(request);
  if (!authorization) return yield* reject('credentials-missing');

  const access = yield* verifyDpopAccessToken(
    authorization.accessToken,
    input.policy,
    input.tokenConfig,
    input.clock,
  );
  const ath = createHash('sha256')
    .update(authorization.accessToken, 'ascii')
    .digest('base64url');
  yield* verifyProof({
    proof: authorization.proof,
    method: request.method,
    expectedHtu: `${input.publicOrigin}${requestUrl.pathname}`,
    expectedJkt: access.jkt,
    expectedAth: ath,
    policy: input.policy,
    replay: input.replay,
    clock: input.clock,
  });
  return { kind: 'authenticated', subject: access.subject };
});

/** Authenticates a consumer's request, or says which check rejected it or what this server lacked to decide. */
export function authenticateDpopConsumerRequest(
  request: Request,
  input: ConsumerRequestInput,
): Effect.Effect<DpopConsumerAuthentication> {
  return settleRejection('dpop_request_authentication', authenticateRequest(request, input)).pipe(
    Effect.map((result): DpopConsumerAuthentication => (
      result.kind === 'rejected' ? { kind: 'unauthorized', reason: result.reason } : result
    )),
    Effect.catch((cause) => Effect.succeed<DpopConsumerAuthentication>({ kind: 'unavailable', cause })),
  );
}
