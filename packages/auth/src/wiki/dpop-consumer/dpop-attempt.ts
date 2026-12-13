import 'server-only';

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  boundDpopAttemptCodec,
  dpopCompactJwtSchema,
  dpopPollSecretSchema,
  type BoundDpopAttemptEnvelope,
  type DpopAttemptCreateResponse,
} from '@daoyuan/auth/contracts';
import { getDpopConsumerPolicy } from '@daoyuan/auth/server/dpop-consumer';
import { z } from 'zod';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import type {
  DpopAttemptCompletion,
  DpopAttemptRepository,
  DpopAttemptState,
} from './dpop-attempt-repository';

type RandomBytes = (size: number) => Uint8Array;

export type DpopAttemptPollResult =
  | { kind: 'pending' }
  | { kind: 'completed'; result: DpopAttemptCompletion }
  | { kind: 'invalid' };

const secretDigestSchema = z.string().regex(/^[a-f0-9]{64}$/u);

function digestPollSecret(pollSecret: string): string {
  return createHash('sha256').update(pollSecret, 'ascii').digest('hex');
}

function digestsEqual(left: string, right: string): boolean {
  if (
    !secretDigestSchema.safeParse(left).success
    || !secretDigestSchema.safeParse(right).success
  ) return false;
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

function bindingsEqual(
  left: BoundDpopAttemptEnvelope,
  right: BoundDpopAttemptEnvelope,
): boolean {
  return left.schemaVersion === right.schemaVersion
    && left.data.attemptId === right.data.attemptId
    && left.data.consumerPolicyId === right.data.consumerPolicyId
    && left.data.jkt === right.data.jkt
    && left.data.legalVersion === right.data.legalVersion;
}

function dpopStartUrl(authOrigin: string, attemptId: string): string {
  const url = new URL('/api/auth/discord/start', authOrigin);
  url.searchParams.set('mode', 'dpop');
  url.searchParams.set('attemptId', attemptId);
  return url.toString();
}

export const createDpopConsumerAttempt = Effect.fn('auth.create-dpop-consumer-attempt')(function* (
  attemptValue: BoundDpopAttemptEnvelope,
  authOrigin: string,
  repository: DpopAttemptRepository,
  now: Date = new Date(),
  getRandomBytes: RandomBytes = randomBytes,
): Effect.fn.Return<DpopAttemptCreateResponse, unknown> {
  const attempt = boundDpopAttemptCodec.decode(attemptValue);
  const policy = getDpopConsumerPolicy(attempt.data.consumerPolicyId);
  const pollSecret = Buffer.from(getRandomBytes(32)).toString('base64url');
  if (!dpopPollSecretSchema.safeParse(pollSecret).success) {
    return yield* Effect.fail(new Error('DPoP attempt unavailable'));
  }
  const created = yield* portStep(() => repository.create(
    attempt,
    digestPollSecret(pollSecret),
    policy.attemptTtlSeconds,
  ));
  if (!created) return yield* Effect.fail(new Error('DPoP attempt unavailable'));
  return {
    attempt,
    pollSecret,
    expiresAt: new Date(
      now.getTime() + policy.attemptTtlSeconds * 1_000,
    ).toISOString(),
    startUrl: dpopStartUrl(authOrigin, attempt.data.attemptId),
  };
});

/** Claims the attempt for the browser whose claim token has `claimDigest` (lowercase hex SHA-256). */
export const claimDpopConsumerAttempt = Effect.fn('auth.claim-dpop-consumer-attempt')(function* (
  attemptId: string,
  claimDigest: string,
  repository: DpopAttemptRepository,
): Effect.fn.Return<BoundDpopAttemptEnvelope | null, unknown> {
  if (!secretDigestSchema.safeParse(claimDigest).success) return null;
  const claimed = yield* portStep(() => repository.claim(attemptId, claimDigest));
  if (!claimed) return null;
  const decoded = boundDpopAttemptCodec.safeDecode(claimed);
  return decoded.success && decoded.data.data.attemptId === attemptId
    ? decoded.data
    : null;
});

export function completeDpopConsumerAttempt(
  attemptValue: BoundDpopAttemptEnvelope,
  result: DpopAttemptCompletion,
  repository: DpopAttemptRepository,
): Promise<boolean> {
  const decoded = boundDpopAttemptCodec.safeDecode(attemptValue);
  if (!decoded.success) return Promise.resolve(false);
  if (result.ok && !dpopCompactJwtSchema.safeParse(result.grant).success) {
    return Promise.resolve(false);
  }
  return repository.complete(decoded.data, result);
}

/**
 * Whether the attempt holds this successful completion. The read-back proves
 * that a write whose response was lost committed; it cannot tell a completion
 * the poll already consumed from an expired attempt.
 */
export const holdsDpopConsumerCompletion = Effect.fn('auth.holds-dpop-consumer-completion')(function* (
  attemptValue: BoundDpopAttemptEnvelope,
  completion: Extract<DpopAttemptCompletion, { ok: true }>,
  repository: DpopAttemptRepository,
): Effect.fn.Return<boolean, unknown> {
  const decoded = boundDpopAttemptCodec.safeDecode(attemptValue);
  if (!decoded.success) return false;
  const observed = yield* portStep(() => repository.read(decoded.data.data.attemptId));
  return observed?.status === 'completed'
    && bindingsEqual(observed.attempt, decoded.data)
    && observed.result.ok
    && observed.result.grant === completion.grant;
});

function stateMatches(
  state: DpopAttemptState,
  attempt: BoundDpopAttemptEnvelope,
  expectedDigest: string,
): boolean {
  return bindingsEqual(state.attempt, attempt)
    && digestsEqual(state.secretDigest, expectedDigest);
}

export const pollDpopConsumerAttempt = Effect.fn('auth.poll-dpop-consumer-attempt')(function* (
  attemptValue: BoundDpopAttemptEnvelope,
  pollSecret: string,
  repository: DpopAttemptRepository,
): Effect.fn.Return<DpopAttemptPollResult, unknown> {
  const decoded = boundDpopAttemptCodec.safeDecode(attemptValue);
  if (
    !decoded.success
    || !dpopPollSecretSchema.safeParse(pollSecret).success
  ) return { kind: 'invalid' };
  const attempt = decoded.data;
  const expectedDigest = digestPollSecret(pollSecret);
  const observed = yield* portStep(() => repository.read(attempt.data.attemptId));
  if (!observed || !stateMatches(observed, attempt, expectedDigest)) {
    return { kind: 'invalid' };
  }
  if (observed.status !== 'completed') return { kind: 'pending' };

  const consumed = yield* portStep(() => repository.consume(attempt.data.attemptId));
  if (
    !consumed
    || consumed.status !== 'completed'
    || !stateMatches(consumed, attempt, expectedDigest)
  ) return { kind: 'invalid' };
  return { kind: 'completed', result: consumed.result };
});
