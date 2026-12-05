import 'server-only';

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  externalAuthPollSecretSchema,
  isExternalAuthAttemptId,
  isExternalAuthEmbedReturnTo,
  type DaoyuanWikiLegalVersion,
  type ExternalAuthAttemptCreateResponse,
} from '@daoyuan/auth/contracts';
import type {
  ExternalEmbedAttemptCompletion,
  ExternalEmbedAttemptRepository,
  ExternalEmbedAttemptState,
} from './external-attempt-repository';

export const EXTERNAL_EMBED_AUTH_ATTEMPT_TTL_SECONDS = 5 * 60;
/**
 * Each try owns the repository's Redis operation deadline, so two tries bound
 * the request while absorbing one slow SET.
 */
const MAX_ATTEMPT_CREATION_TRIES = 2;

type RandomBytes = (size: number) => Uint8Array;

export type ExternalEmbedAttemptPollResult =
  | { kind: 'pending' }
  | { kind: 'completed'; result: ExternalEmbedAttemptCompletion }
  | { kind: 'invalid' };

function isTimeout(error: unknown): boolean {
  return error instanceof Error && error.name === 'TimeoutError';
}

function randomBase64Url(size: number, getRandomBytes: RandomBytes): string {
  return Buffer.from(getRandomBytes(size)).toString('base64url');
}

export function digestExternalAuthPollSecret(pollSecret: string): string {
  return createHash('sha256').update(pollSecret, 'ascii').digest('hex');
}

function digestsEqual(left: string, right: string): boolean {
  if (!/^[a-f0-9]{64}$/u.test(left) || !/^[a-f0-9]{64}$/u.test(right)) return false;
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

function externalStartUrl(authOrigin: string, attemptId: string, returnTo: string): string {
  const url = new URL('/api/auth/discord/start', authOrigin);
  url.searchParams.set('surface', 'embed');
  url.searchParams.set('mode', 'external');
  url.searchParams.set('returnTo', returnTo);
  url.searchParams.set('attemptId', attemptId);
  return url.toString();
}

export async function createExternalEmbedAuthAttempt(
  returnTo: string,
  legalVersion: DaoyuanWikiLegalVersion,
  authOrigin: string,
  repository: ExternalEmbedAttemptRepository,
  now = new Date(),
  getRandomBytes: RandomBytes = randomBytes,
): Promise<ExternalAuthAttemptCreateResponse> {
  if (!isExternalAuthEmbedReturnTo(returnTo)) throw new Error('Invalid external Auth return path');

  // A try that is not stored, including a SET that timed out after it may have
  // committed, is abandoned: its identifier and secret never leave the server,
  // so the orphan cannot be started or polled and expires with its TTL. Each
  // try draws fresh values; nothing is reused or overwritten.
  for (let attempt = 1; ; attempt += 1) {
    const attemptId = randomBase64Url(24, getRandomBytes);
    const pollSecret = randomBase64Url(32, getRandomBytes);
    let stored: boolean;
    try {
      stored = await repository.create(
        attemptId,
        digestExternalAuthPollSecret(pollSecret),
        legalVersion,
        EXTERNAL_EMBED_AUTH_ATTEMPT_TTL_SECONDS,
      );
    } catch (error) {
      if (attempt < MAX_ATTEMPT_CREATION_TRIES && isTimeout(error)) continue;
      throw error;
    }
    if (!stored) {
      if (attempt < MAX_ATTEMPT_CREATION_TRIES) continue;
      throw new Error('External Auth attempt unavailable');
    }
    return {
      attemptId,
      pollSecret,
      expiresAt: new Date(
        now.getTime() + EXTERNAL_EMBED_AUTH_ATTEMPT_TTL_SECONDS * 1_000,
      ).toISOString(),
      startUrl: externalStartUrl(authOrigin, attemptId, returnTo),
    };
  }
}

/** Claims the attempt for the browser whose claim token has `claimDigest` (lowercase hex SHA-256). */
export function claimExternalEmbedAuthAttempt(
  attemptId: string,
  claimDigest: string,
  repository: ExternalEmbedAttemptRepository,
): Promise<DaoyuanWikiLegalVersion | null> {
  if (!isExternalAuthAttemptId(attemptId) || !/^[a-f0-9]{64}$/u.test(claimDigest)) return Promise.resolve(null);
  return repository.claim(attemptId, claimDigest);
}

export function completeExternalEmbedAuthAttempt(
  attemptId: string,
  result: ExternalEmbedAttemptCompletion,
  repository: ExternalEmbedAttemptRepository,
): Promise<boolean> {
  if (!isExternalAuthAttemptId(attemptId)) return Promise.resolve(false);
  if (result.ok && (result.sessionToken.length < 1 || result.sessionToken.length > 4_096)) {
    return Promise.resolve(false);
  }
  return repository.complete(attemptId, result);
}

/**
 * Whether the attempt holds this successful completion. The read-back proves
 * that a write whose response was lost committed; it cannot tell a completion
 * the poll already consumed from an expired attempt.
 */
export async function holdsExternalEmbedAuthCompletion(
  attemptId: string,
  completion: Extract<ExternalEmbedAttemptCompletion, { ok: true }>,
  repository: ExternalEmbedAttemptRepository,
): Promise<boolean> {
  if (!isExternalAuthAttemptId(attemptId)) return false;
  const observed = await repository.read(attemptId);
  return observed?.status === 'completed'
    && observed.result.ok
    && observed.result.sessionToken === completion.sessionToken;
}

function stateHasDigest(
  state: ExternalEmbedAttemptState,
  expectedDigest: string,
): boolean {
  return digestsEqual(state.secretDigest, expectedDigest);
}

export async function pollExternalEmbedAuthAttempt(
  attemptId: string,
  pollSecret: string,
  repository: ExternalEmbedAttemptRepository,
): Promise<ExternalEmbedAttemptPollResult> {
  if (
    !isExternalAuthAttemptId(attemptId)
    || !externalAuthPollSecretSchema.safeParse(pollSecret).success
  ) return { kind: 'invalid' };
  const expectedDigest = digestExternalAuthPollSecret(pollSecret);
  const observed = await repository.read(attemptId);
  if (!observed || !stateHasDigest(observed, expectedDigest)) return { kind: 'invalid' };
  if (observed.status !== 'completed') return { kind: 'pending' };

  const consumed = await repository.consume(attemptId);
  if (
    !consumed
    || consumed.status !== 'completed'
    || !stateHasDigest(consumed, expectedDigest)
  ) return { kind: 'invalid' };
  return { kind: 'completed', result: consumed.result };
}
