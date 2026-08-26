import 'server-only';

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  boundDpopAttemptCodec,
  dpopCompactJwtSchema,
  dpopPollSecretSchema,
  type BoundDpopAttemptEnvelope,
  type DpopAttemptCreateResponse,
} from '@daoyuan/auth/contracts';
import { z } from 'zod';
import type {
  DpopAttemptCompletion,
  DpopAttemptRepository,
  DpopAttemptState,
} from './dpop-attempt-repository';
import { getPersistentDpopConsumerPolicy } from './consumer-registry';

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
    && left.data.jkt === right.data.jkt;
}

function dpopStartUrl(authOrigin: string, attemptId: string): string {
  const url = new URL('/api/auth/discord/start', authOrigin);
  url.searchParams.set('mode', 'dpop');
  url.searchParams.set('attemptId', attemptId);
  url.searchParams.set('legalVersion', DAOYUAN_WIKI_LEGAL_VERSION);
  return url.toString();
}

export async function createDpopConsumerAttempt(
  attemptValue: BoundDpopAttemptEnvelope,
  authOrigin: string,
  repository: DpopAttemptRepository,
  now = new Date(),
  getRandomBytes: RandomBytes = randomBytes,
): Promise<DpopAttemptCreateResponse> {
  const attempt = boundDpopAttemptCodec.decode(attemptValue);
  const policy = getPersistentDpopConsumerPolicy(attempt.data.consumerPolicyId);
  if (!policy) throw new Error('DPoP consumer policy unavailable');
  const pollSecret = Buffer.from(getRandomBytes(32)).toString('base64url');
  if (!dpopPollSecretSchema.safeParse(pollSecret).success) {
    throw new Error('DPoP attempt unavailable');
  }
  const created = await repository.create(
    attempt,
    digestPollSecret(pollSecret),
    policy.attemptTtlSeconds,
  );
  if (!created) throw new Error('DPoP attempt unavailable');
  return {
    attempt,
    pollSecret,
    expiresAt: new Date(
      now.getTime() + policy.attemptTtlSeconds * 1_000,
    ).toISOString(),
    startUrl: dpopStartUrl(authOrigin, attempt.data.attemptId),
  };
}

export async function claimDpopConsumerAttempt(
  attemptId: string,
  repository: DpopAttemptRepository,
): Promise<BoundDpopAttemptEnvelope | null> {
  const claimed = await repository.claim(attemptId);
  if (!claimed) return null;
  const decoded = boundDpopAttemptCodec.safeDecode(claimed);
  return decoded.success && decoded.data.data.attemptId === attemptId
    ? decoded.data
    : null;
}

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

function stateMatches(
  state: DpopAttemptState,
  attempt: BoundDpopAttemptEnvelope,
  expectedDigest: string,
): boolean {
  return bindingsEqual(state.attempt, attempt)
    && digestsEqual(state.secretDigest, expectedDigest);
}

export async function pollDpopConsumerAttempt(
  attemptValue: BoundDpopAttemptEnvelope,
  pollSecret: string,
  repository: DpopAttemptRepository,
): Promise<DpopAttemptPollResult> {
  const decoded = boundDpopAttemptCodec.safeDecode(attemptValue);
  if (
    !decoded.success
    || !dpopPollSecretSchema.safeParse(pollSecret).success
  ) return { kind: 'invalid' };
  const attempt = decoded.data;
  const expectedDigest = digestPollSecret(pollSecret);
  const observed = await repository.read(attempt.data.attemptId);
  if (!observed || !stateMatches(observed, attempt, expectedDigest)) {
    return { kind: 'invalid' };
  }
  if (observed.status !== 'completed') return { kind: 'pending' };

  const consumed = await repository.consume(attempt.data.attemptId);
  if (
    !consumed
    || consumed.status !== 'completed'
    || !stateMatches(consumed, attempt, expectedDigest)
  ) return { kind: 'invalid' };
  return { kind: 'completed', result: consumed.result };
}
