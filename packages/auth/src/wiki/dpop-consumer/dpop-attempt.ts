import 'server-only';

import { randomBytes } from 'node:crypto';
import {
  buildAuthAttemptStartUrl,
  sameBoundDpopAttempt,
  type BoundDpopAttemptEnvelope,
  type DpopAttemptCreateResponse,
} from '@daoyuan/auth/contracts';
import { getDpopConsumerPolicy } from '@daoyuan/auth/server/dpop-consumer';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import {
  attemptSecretDigestsEqual,
  digestAttemptSecret,
} from '../attempt-secret';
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

export const createDpopConsumerAttempt = Effect.fn('auth.create-dpop-consumer-attempt')(function* (
  attempt: BoundDpopAttemptEnvelope,
  authOrigin: string,
  repository: DpopAttemptRepository,
  now: Date = new Date(),
  getRandomBytes: RandomBytes = randomBytes,
): Effect.fn.Return<DpopAttemptCreateResponse, unknown> {
  const policy = getDpopConsumerPolicy(attempt.data.consumerPolicyId);
  const pollSecret = Buffer.from(getRandomBytes(32)).toString('base64url');
  const created = yield* portStep(() => repository.create(
    attempt,
    digestAttemptSecret(pollSecret),
    policy.attemptTtlSeconds,
  ));
  if (!created) return yield* Effect.fail(new Error('DPoP attempt unavailable'));
  return {
    attempt,
    pollSecret,
    expiresAt: new Date(
      now.getTime() + policy.attemptTtlSeconds * 1_000,
    ).toISOString(),
    startUrl: buildAuthAttemptStartUrl(authOrigin, { mode: 'dpop', attemptId: attempt.data.attemptId }),
  };
});

/** Claims the attempt for the browser whose claim token has `claimDigest` (lowercase hex SHA-256). */
export const claimDpopConsumerAttempt = Effect.fn('auth.claim-dpop-consumer-attempt')(function* (
  attemptId: string,
  claimDigest: string,
  repository: DpopAttemptRepository,
): Effect.fn.Return<BoundDpopAttemptEnvelope | null, unknown> {
  const claimed = yield* portStep(() => repository.claim(attemptId, claimDigest));
  return claimed?.data.attemptId === attemptId ? claimed : null;
});

/**
 * Whether the attempt holds this successful completion. The read-back proves
 * that a write whose response was lost committed; it cannot tell a completion
 * the poll already consumed from an expired attempt.
 */
export const holdsDpopConsumerCompletion = Effect.fn('auth.holds-dpop-consumer-completion')(function* (
  attempt: BoundDpopAttemptEnvelope,
  completion: Extract<DpopAttemptCompletion, { ok: true }>,
  repository: DpopAttemptRepository,
): Effect.fn.Return<boolean, unknown> {
  const observed = yield* portStep(() => repository.read(attempt.data.attemptId));
  return observed?.status === 'completed'
    && sameBoundDpopAttempt(observed.attempt.data, attempt.data)
    && observed.result.ok
    && observed.result.grant === completion.grant;
});

function stateMatches(
  state: DpopAttemptState,
  attempt: BoundDpopAttemptEnvelope,
  expectedDigest: string,
): boolean {
  return sameBoundDpopAttempt(state.attempt.data, attempt.data)
    && attemptSecretDigestsEqual(state.secretDigest, expectedDigest);
}

export const pollDpopConsumerAttempt = Effect.fn('auth.poll-dpop-consumer-attempt')(function* (
  attempt: BoundDpopAttemptEnvelope,
  pollSecret: string,
  repository: DpopAttemptRepository,
): Effect.fn.Return<DpopAttemptPollResult, unknown> {
  const expectedDigest = digestAttemptSecret(pollSecret);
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
