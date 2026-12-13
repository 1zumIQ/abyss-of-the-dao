import { describe, expect, it } from 'vitest';

import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  encodeBoundDpopAttempt,
} from '@daoyuan/auth/contracts';
import type {
  DpopAttemptCompletion,
  DpopAttemptRepository,
  DpopAttemptState,
} from './dpop-attempt-repository';
import {
  claimDpopConsumerAttempt,
  completeDpopConsumerAttempt,
  createDpopConsumerAttempt,
  pollDpopConsumerAttempt,
} from './dpop-attempt';
import { runPromise } from '@daoyuan/effect-kit/run';

const NOW = new Date('2026-07-23T08:00:00.000Z');
const ATTEMPT = encodeBoundDpopAttempt({
  attemptId: 'a'.repeat(32),
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
});
const GRANT = 'grant.payload.signature';

const CLAIM_DIGEST = 'c'.repeat(64);

class MemoryRepository implements DpopAttemptRepository {
  state?: DpopAttemptState;
  claimDigest?: string;

  create(
    attempt: typeof ATTEMPT,
    secretDigest: string,
    _ttlSeconds: number,
  ): Promise<boolean> {
    if (this.state) return Promise.resolve(false);
    this.state = { status: 'created', attempt, secretDigest };
    return Promise.resolve(true);
  }

  claim(attemptId: string, claimDigest: string): Promise<typeof ATTEMPT | null> {
    if (this.state?.attempt.data.attemptId !== attemptId) return Promise.resolve(null);
    if (this.state.status === 'started' && this.claimDigest === claimDigest) {
      return Promise.resolve(this.state.attempt);
    }
    if (this.state.status !== 'created') return Promise.resolve(null);
    this.state = { ...this.state, status: 'started' };
    this.claimDigest = claimDigest;
    return Promise.resolve(this.state.attempt);
  }

  complete(
    attempt: typeof ATTEMPT,
    result: DpopAttemptCompletion,
  ): Promise<boolean> {
    if (
      this.state?.status !== 'started'
      || JSON.stringify(this.state.attempt) !== JSON.stringify(attempt)
    ) return Promise.resolve(false);
    this.state = { ...this.state, status: 'completed', result };
    return Promise.resolve(true);
  }

  read(): Promise<DpopAttemptState | null> {
    return Promise.resolve(this.state ?? null);
  }

  consume(): Promise<DpopAttemptState | null> {
    const state = this.state ?? null;
    this.state = undefined;
    return Promise.resolve(state);
  }
}

describe('bound DPoP consumer attempt', () => {
  it('creates a five-minute one-time attempt with no policy overrides in the URL', async () => {
    const repository = new MemoryRepository();
    const created = await runPromise(createDpopConsumerAttempt(
      ATTEMPT,
      'https://wiki.example',
      repository,
      NOW,
      () => Buffer.alloc(32, 7),
    ));

    expect(created).toEqual({
      attempt: ATTEMPT,
      pollSecret: Buffer.alloc(32, 7).toString('base64url'),
      expiresAt: '2026-07-23T08:05:00.000Z',
      startUrl: `https://wiki.example/api/auth/discord/start?mode=dpop&attemptId=${ATTEMPT.data.attemptId}`,
    });
    expect(created.startUrl).not.toContain('scope');
    expect(created.startUrl).not.toContain('audience');
    expect(created.startUrl).not.toContain('jkt');
  });

  it('fails closed on policy/jkt mismatch and consumes only the first valid result', async () => {
    const repository = new MemoryRepository();
    const created = await runPromise(createDpopConsumerAttempt(
      ATTEMPT,
      'https://wiki.example',
      repository,
      NOW,
      () => Buffer.alloc(32, 8),
    ));
    await expect(runPromise(claimDpopConsumerAttempt(ATTEMPT.data.attemptId, CLAIM_DIGEST, repository)))
      .resolves.toEqual(ATTEMPT);

    const mismatchedJkt = encodeBoundDpopAttempt({
      ...ATTEMPT.data,
      jkt: 'k'.repeat(43),
    });
    await expect(completeDpopConsumerAttempt(
      mismatchedJkt,
      { ok: true, grant: GRANT },
      repository,
    )).resolves.toBe(false);
    await expect(completeDpopConsumerAttempt(
      ATTEMPT,
      { ok: true, grant: GRANT },
      repository,
    )).resolves.toBe(true);
    await expect(completeDpopConsumerAttempt(
      ATTEMPT,
      { ok: false, error: 'failed' },
      repository,
    )).resolves.toBe(false);

    await expect(runPromise(pollDpopConsumerAttempt(
      ATTEMPT,
      created.pollSecret,
      repository,
    ))).resolves.toEqual({
      kind: 'completed',
      result: { ok: true, grant: GRANT },
    });
    await expect(runPromise(pollDpopConsumerAttempt(
      ATTEMPT,
      created.pollSecret,
      repository,
    ))).resolves.toEqual({ kind: 'invalid' });
  });

  it('does not consume or reveal an attempt for a wrong binding or poll secret', async () => {
    const repository = new MemoryRepository();
    const created = await runPromise(createDpopConsumerAttempt(
      ATTEMPT,
      'https://wiki.example',
      repository,
      NOW,
      () => Buffer.alloc(32, 9),
    ));
    await runPromise(claimDpopConsumerAttempt(ATTEMPT.data.attemptId, CLAIM_DIGEST, repository));
    await completeDpopConsumerAttempt(
      ATTEMPT,
      { ok: false, error: 'cancelled' },
      repository,
    );

    await expect(runPromise(pollDpopConsumerAttempt(
      ATTEMPT,
      'x'.repeat(43),
      repository,
    ))).resolves.toEqual({ kind: 'invalid' });
    expect(repository.state?.status).toBe('completed');

    const wrongBinding = encodeBoundDpopAttempt({
      ...ATTEMPT.data,
      jkt: 'z'.repeat(43),
    });
    await expect(runPromise(pollDpopConsumerAttempt(
      wrongBinding,
      created.pollSecret,
      repository,
    ))).resolves.toEqual({ kind: 'invalid' });
    expect(repository.state?.status).toBe('completed');
  });
});
