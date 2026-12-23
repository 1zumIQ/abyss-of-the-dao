import 'server-only';

import { randomBytes } from 'node:crypto';
import {
  buildAuthAttemptStartUrl,
  type DaoyuanWikiLegalVersion,
  type ExternalAuthAttemptCreateResponse,
} from '@daoyuan/auth/contracts';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import {
  attemptSecretDigestsEqual,
  digestAttemptSecret,
} from '../attempt-secret';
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

export const createExternalEmbedAuthAttempt = Effect.fn('auth.create-external-embed-auth-attempt')(function* (
  returnTo: string,
  legalVersion: DaoyuanWikiLegalVersion,
  authOrigin: string,
  repository: ExternalEmbedAttemptRepository,
  now: Date = new Date(),
  getRandomBytes: RandomBytes = randomBytes,
): Effect.fn.Return<ExternalAuthAttemptCreateResponse, unknown> {
  // A try that is not stored, including a SET that timed out after it may have
  // committed, is abandoned: its identifier and secret never leave the server,
  // so the orphan cannot be started or polled and expires with its TTL. Each
  // try draws fresh values; nothing is reused or overwritten.
  for (let attempt = 1; ; attempt += 1) {
    const attemptId = randomBase64Url(24, getRandomBytes);
    const pollSecret = randomBase64Url(32, getRandomBytes);
    const created = yield* Effect.result(portStep(() => repository.create(
      attemptId,
      digestAttemptSecret(pollSecret),
      legalVersion,
      EXTERNAL_EMBED_AUTH_ATTEMPT_TTL_SECONDS,
    )));
    if (created._tag === 'Failure') {
      if (attempt < MAX_ATTEMPT_CREATION_TRIES && isTimeout(created.failure)) continue;
      return yield* Effect.fail(created.failure);
    }
    const stored = created.success;
    if (!stored) {
      if (attempt < MAX_ATTEMPT_CREATION_TRIES) continue;
      return yield* Effect.fail(new Error('External Auth attempt unavailable'));
    }
    return {
      attemptId,
      pollSecret,
      expiresAt: new Date(
        now.getTime() + EXTERNAL_EMBED_AUTH_ATTEMPT_TTL_SECONDS * 1_000,
      ).toISOString(),
      startUrl: buildAuthAttemptStartUrl(authOrigin, { surface: 'embed', mode: 'external', returnTo, attemptId }),
    };
  }
});

/**
 * Whether the attempt holds this successful completion. The read-back proves
 * that a write whose response was lost committed; it cannot tell a completion
 * the poll already consumed from an expired attempt.
 */
export const holdsExternalEmbedAuthCompletion = Effect.fn('auth.holds-external-embed-auth-completion')(function* (
  attemptId: string,
  completion: Extract<ExternalEmbedAttemptCompletion, { ok: true }>,
  repository: ExternalEmbedAttemptRepository,
): Effect.fn.Return<boolean, unknown> {
  const observed = yield* portStep(() => repository.read(attemptId));
  return observed?.status === 'completed'
    && observed.result.ok
    && observed.result.sessionToken === completion.sessionToken;
});

function stateHasDigest(
  state: ExternalEmbedAttemptState,
  expectedDigest: string,
): boolean {
  return attemptSecretDigestsEqual(state.secretDigest, expectedDigest);
}

export const pollExternalEmbedAuthAttempt = Effect.fn('auth.poll-external-embed-auth-attempt')(function* (
  attemptId: string,
  pollSecret: string,
  repository: ExternalEmbedAttemptRepository,
): Effect.fn.Return<ExternalEmbedAttemptPollResult, unknown> {
  const expectedDigest = digestAttemptSecret(pollSecret);
  const observed = yield* portStep(() => repository.read(attemptId));
  if (!observed || !stateHasDigest(observed, expectedDigest)) return { kind: 'invalid' };
  if (observed.status !== 'completed') return { kind: 'pending' };

  const consumed = yield* portStep(() => repository.consume(attemptId));
  if (
    !consumed
    || consumed.status !== 'completed'
    || !stateHasDigest(consumed, expectedDigest)
  ) return { kind: 'invalid' };
  return { kind: 'completed', result: consumed.result };
});
