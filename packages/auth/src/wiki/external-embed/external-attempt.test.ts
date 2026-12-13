import { describe, expect, it, vi } from 'vitest';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import type {
  ExternalEmbedAttemptCompletion,
  ExternalEmbedAttemptRepository,
  ExternalEmbedAttemptState,
} from './external-attempt-repository';
import {
  EXTERNAL_EMBED_AUTH_ATTEMPT_TTL_SECONDS,
  claimExternalEmbedAuthAttempt,
  completeExternalEmbedAuthAttempt,
  createExternalEmbedAuthAttempt,
  digestExternalAuthPollSecret,
  pollExternalEmbedAuthAttempt,
} from './external-attempt';
import { runPromise } from '@daoyuan/effect-kit/run';

const CLAIM_DIGEST = 'c'.repeat(64);

class MemoryRepository implements ExternalEmbedAttemptRepository {
  readonly attempts = new Map<string, ExternalEmbedAttemptState>();
  readonly claims = new Map<string, string>();
  readonly consumed: string[] = [];

  async create(
    attemptId: string,
    secretDigest: string,
    legalVersion: typeof DAOYUAN_WIKI_LEGAL_VERSION,
  ): Promise<boolean> {
    if (this.attempts.has(attemptId)) return false;
    this.attempts.set(attemptId, { status: 'created', secretDigest, legalVersion });
    return true;
  }

  async claim(attemptId: string, claimDigest: string): Promise<typeof DAOYUAN_WIKI_LEGAL_VERSION | null> {
    const current = this.attempts.get(attemptId);
    if (current?.status === 'started' && this.claims.get(attemptId) === claimDigest) return current.legalVersion;
    if (current?.status !== 'created') return null;
    this.claims.set(attemptId, claimDigest);
    this.attempts.set(attemptId, {
      status: 'started',
      secretDigest: current.secretDigest,
      legalVersion: current.legalVersion,
    });
    return current.legalVersion;
  }

  async complete(attemptId: string, result: ExternalEmbedAttemptCompletion): Promise<boolean> {
    const current = this.attempts.get(attemptId);
    if (current?.status !== 'started') return false;
    this.attempts.set(attemptId, {
      status: 'completed',
      secretDigest: current.secretDigest,
      legalVersion: current.legalVersion,
      result,
    });
    return true;
  }

  async read(attemptId: string): Promise<ExternalEmbedAttemptState | null> {
    return this.attempts.get(attemptId) ?? null;
  }

  async consume(attemptId: string): Promise<ExternalEmbedAttemptState | null> {
    const current = this.attempts.get(attemptId) ?? null;
    if (current) {
      this.attempts.delete(attemptId);
      this.consumed.push(attemptId);
    }
    return current;
  }
}

const NOW = new Date('2026-07-21T08:00:00.000Z');

describe('external embed Auth attempt', () => {
  it('creates independent 192-bit and 256-bit values and a public start URL', async () => {
    const repository = new MemoryRepository();
    let fill = 0;
    const created = await runPromise(createExternalEmbedAuthAttempt(
      '/workshop/configurations?tavernSurface=1#details',
      DAOYUAN_WIKI_LEGAL_VERSION,
      'https://daoyuan.example',
      repository,
      NOW,
      (size) => Buffer.alloc(size, fill += 1),
    ));

    expect(created.attemptId).toHaveLength(32);
    expect(created.pollSecret).toHaveLength(43);
    expect(created.expiresAt).toBe(new Date(
      NOW.getTime() + EXTERNAL_EMBED_AUTH_ATTEMPT_TTL_SECONDS * 1_000,
    ).toISOString());
    const startUrl = new URL(created.startUrl);
    expect(startUrl.origin).toBe('https://daoyuan.example');
    expect(startUrl.pathname).toBe('/api/auth/discord/start');
    expect(startUrl.searchParams.get('mode')).toBe('external');
    expect(startUrl.searchParams.get('surface')).toBe('embed');
    expect(startUrl.searchParams.get('attemptId')).toBe(created.attemptId);
    expect(startUrl.searchParams.get('returnTo'))
      .toBe('/workshop/configurations?tavernSurface=1#details');
    expect(startUrl.searchParams.has('legalVersion')).toBe(false);
    expect(created.startUrl).not.toContain(created.pollSecret);
    expect(repository.attempts.get(created.attemptId)).toEqual({
      status: 'created',
      secretDigest: digestExternalAuthPollSecret(created.pollSecret),
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
  });

  it('retries collisions without weakening entropy or replacing state', async () => {
    const repository = new MemoryRepository();
    const create = vi.spyOn(repository, 'create')
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    let byte = 0;

    const created = await runPromise(createExternalEmbedAuthAttempt(
      '/embed/applause',
      DAOYUAN_WIKI_LEGAL_VERSION,
      'https://daoyuan.example',
      repository,
      NOW,
      (size) => Buffer.alloc(size, byte += 1),
    ));

    expect(create).toHaveBeenCalledTimes(2);
    expect(created.attemptId).toHaveLength(32);
    expect(created.pollSecret).toHaveLength(43);
  });

  it('abandons a timed-out SET and stores a fresh, usable attempt', async () => {
    const repository = new MemoryRepository();
    const create = vi.spyOn(repository, 'create');
    // The timed-out SET committed before its response was lost.
    create.mockImplementationOnce(async (...args) => {
      await MemoryRepository.prototype.create.apply(repository, args);
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    });
    let byte = 0;

    const created = await runPromise(createExternalEmbedAuthAttempt(
      '/embed/applause',
      DAOYUAN_WIKI_LEGAL_VERSION,
      'https://daoyuan.example',
      repository,
      NOW,
      (size) => Buffer.alloc(size, byte += 1),
    ));

    expect(create).toHaveBeenCalledTimes(2);
    const [orphanId, orphanDigest] = create.mock.calls[0]!;
    expect(created.attemptId).not.toBe(orphanId);
    expect(digestExternalAuthPollSecret(created.pollSecret)).not.toBe(orphanDigest);
    await expect(claimExternalEmbedAuthAttempt(created.attemptId, CLAIM_DIGEST, repository))
      .resolves.toBe(DAOYUAN_WIKI_LEGAL_VERSION);
    await expect(runPromise(pollExternalEmbedAuthAttempt(orphanId, created.pollSecret, repository)))
      .resolves.toEqual({ kind: 'invalid' });
  });

  it('surfaces a repeated timeout and does not retry other failures', async () => {
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    const timedOut = new MemoryRepository();
    const timedOutCreate = vi.spyOn(timedOut, 'create').mockRejectedValue(timeout);
    await expect(runPromise(createExternalEmbedAuthAttempt(
      '/embed/applause',
      DAOYUAN_WIKI_LEGAL_VERSION,
      'https://daoyuan.example',
      timedOut,
      NOW,
    ))).rejects.toBe(timeout);
    expect(timedOutCreate).toHaveBeenCalledTimes(2);

    const rejected = new Error('Redis rejected the command');
    const failing = new MemoryRepository();
    const failingCreate = vi.spyOn(failing, 'create').mockRejectedValue(rejected);
    await expect(runPromise(createExternalEmbedAuthAttempt(
      '/embed/applause',
      DAOYUAN_WIKI_LEGAL_VERSION,
      'https://daoyuan.example',
      failing,
      NOW,
    ))).rejects.toBe(rejected);
    expect(failingCreate).toHaveBeenCalledTimes(1);
  });

  it.each([
    { state: 'pending', completion: null, polled: { kind: 'pending' } },
    {
      state: 'completed',
      completion: { ok: true, sessionToken: 'encrypted-session' },
      polled: { kind: 'completed', result: { ok: true, sessionToken: 'encrypted-session' } },
    },
  ] as const)('leaves a $state attempt for the next poll when its read times out', async ({ completion, polled }) => {
    const repository = new MemoryRepository();
    const created = await runPromise(createExternalEmbedAuthAttempt(
      '/embed/applause',
      DAOYUAN_WIKI_LEGAL_VERSION,
      'https://daoyuan.example',
      repository,
      NOW,
    ));
    await claimExternalEmbedAuthAttempt(created.attemptId, CLAIM_DIGEST, repository);
    if (completion) await completeExternalEmbedAuthAttempt(created.attemptId, completion, repository);
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    vi.spyOn(repository, 'read').mockRejectedValueOnce(timeout);

    await expect(runPromise(pollExternalEmbedAuthAttempt(created.attemptId, created.pollSecret, repository)))
      .rejects.toBe(timeout);
    expect(repository.consumed).toEqual([]);
    await expect(runPromise(pollExternalEmbedAuthAttempt(created.attemptId, created.pollSecret, repository)))
      .resolves.toEqual(polled);
  });

  it('refuses a completion whose consuming reply was lost instead of delivering it twice', async () => {
    const repository = new MemoryRepository();
    const created = await runPromise(createExternalEmbedAuthAttempt(
      '/embed/applause',
      DAOYUAN_WIKI_LEGAL_VERSION,
      'https://daoyuan.example',
      repository,
      NOW,
    ));
    await claimExternalEmbedAuthAttempt(created.attemptId, CLAIM_DIGEST, repository);
    await completeExternalEmbedAuthAttempt(
      created.attemptId,
      { ok: true, sessionToken: 'encrypted-session' },
      repository,
    );
    const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    const consume = repository.consume.bind(repository);
    vi.spyOn(repository, 'consume').mockImplementationOnce(async (attemptId) => {
      await consume(attemptId);
      throw timeout;
    });

    await expect(runPromise(pollExternalEmbedAuthAttempt(created.attemptId, created.pollSecret, repository)))
      .rejects.toBe(timeout);
    await expect(runPromise(pollExternalEmbedAuthAttempt(created.attemptId, created.pollSecret, repository)))
      .resolves.toEqual({ kind: 'invalid' });
  });

  it('claims and completes only once, then consumes a matching result once', async () => {
    const repository = new MemoryRepository();
    const created = await runPromise(createExternalEmbedAuthAttempt(
      '/embed/applause',
      DAOYUAN_WIKI_LEGAL_VERSION,
      'https://daoyuan.example',
      repository,
      NOW,
      (size) => Buffer.alloc(size, size),
    ));

    await expect(runPromise(pollExternalEmbedAuthAttempt(
      created.attemptId,
      created.pollSecret,
      repository,
    ))).resolves.toEqual({ kind: 'pending' });
    await expect(claimExternalEmbedAuthAttempt(created.attemptId, CLAIM_DIGEST, repository))
      .resolves.toBe(DAOYUAN_WIKI_LEGAL_VERSION);
    await expect(claimExternalEmbedAuthAttempt(created.attemptId, 'd'.repeat(64), repository))
      .resolves.toBeNull();
    await expect(completeExternalEmbedAuthAttempt(
      created.attemptId,
      { ok: true, sessionToken: 'encrypted-session' },
      repository,
    )).resolves.toBe(true);
    await expect(completeExternalEmbedAuthAttempt(
      created.attemptId,
      { ok: false, error: 'failed' },
      repository,
    )).resolves.toBe(false);

    await expect(runPromise(pollExternalEmbedAuthAttempt(
      created.attemptId,
      'x'.repeat(43),
      repository,
    ))).resolves.toEqual({ kind: 'invalid' });
    expect(repository.consumed).toEqual([]);
    await expect(runPromise(pollExternalEmbedAuthAttempt(
      created.attemptId,
      created.pollSecret,
      repository,
    ))).resolves.toEqual({
      kind: 'completed',
      result: { ok: true, sessionToken: 'encrypted-session' },
    });
    await expect(runPromise(pollExternalEmbedAuthAttempt(
      created.attemptId,
      created.pollSecret,
      repository,
    ))).resolves.toEqual({ kind: 'invalid' });
    expect(repository.consumed).toEqual([created.attemptId]);
  });
});
