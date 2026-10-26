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
const MAX_ATTEMPT_CREATION_TRIES = 3;

type RandomBytes = (size: number) => Uint8Array;

export type ExternalEmbedAttemptPollResult =
  | { kind: 'pending' }
  | { kind: 'completed'; result: ExternalEmbedAttemptCompletion }
  | { kind: 'invalid' };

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

  for (let attempt = 0; attempt < MAX_ATTEMPT_CREATION_TRIES; attempt += 1) {
    const attemptId = randomBase64Url(24, getRandomBytes);
    const pollSecret = randomBase64Url(32, getRandomBytes);
    const stored = await repository.create(
      attemptId,
      digestExternalAuthPollSecret(pollSecret),
      legalVersion,
      EXTERNAL_EMBED_AUTH_ATTEMPT_TTL_SECONDS,
    );
    if (!stored) continue;
    return {
      attemptId,
      pollSecret,
      expiresAt: new Date(
        now.getTime() + EXTERNAL_EMBED_AUTH_ATTEMPT_TTL_SECONDS * 1_000,
      ).toISOString(),
      startUrl: externalStartUrl(authOrigin, attemptId, returnTo),
    };
  }
  throw new Error('External Auth attempt unavailable');
}

export function claimExternalEmbedAuthAttempt(
  attemptId: string,
  repository: ExternalEmbedAttemptRepository,
): Promise<DaoyuanWikiLegalVersion | null> {
  if (!isExternalAuthAttemptId(attemptId)) return Promise.resolve(null);
  return repository.claim(attemptId);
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
