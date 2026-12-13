import { describe, expect, it, vi, type Mocked } from 'vitest';
import type { EmbedGrantRepository } from './embed-grant-repository';
import { createEmbedGrant, EMBED_GRANT_TTL_SECONDS, redeemEmbedGrant } from './embed-grant';
import { runPromise } from '@daoyuan/effect-kit/run';

function repository(overrides: Partial<EmbedGrantRepository> = {}): Mocked<EmbedGrantRepository> {
  return {
    storeOneTimeGrant: vi.fn(async () => true),
    consumeOneTimeGrant: vi.fn(async () => null),
    ...overrides,
  } as Mocked<EmbedGrantRepository>;
}

describe('Auth embed grant service', () => {
  it('creates an opaque grant through the repository with the fixed TTL', async () => {
    const repo = repository();
    const grant = await runPromise(createEmbedGrant('session-token', repo));

    expect(grant).toMatch(/^[A-Za-z0-9_-]{32}$/u);
    expect(repo.storeOneTimeGrant).toHaveBeenCalledWith(
      grant,
      'session-token',
      EMBED_GRANT_TTL_SECONDS,
    );
  });

  it('fails closed when the one-shot grant cannot be stored', async () => {
    const repo = repository({ storeOneTimeGrant: vi.fn(async () => false) });
    await expect(runPromise(createEmbedGrant('session-token', repo))).rejects.toThrow('Embed grant unavailable');
  });

  it('validates before consuming and only returns bounded string payloads', async () => {
    const repo = repository({ consumeOneTimeGrant: vi.fn(async () => 'session-token') });
    await expect(runPromise(redeemEmbedGrant('invalid grant', repo))).resolves.toBeNull();
    expect(repo.consumeOneTimeGrant).not.toHaveBeenCalled();

    const grant = 'a'.repeat(32);
    await expect(runPromise(redeemEmbedGrant(grant, repo))).resolves.toBe('session-token');
    expect(repo.consumeOneTimeGrant).toHaveBeenCalledWith(grant);

    repo.consumeOneTimeGrant.mockResolvedValueOnce('x'.repeat(4097));
    await expect(runPromise(redeemEmbedGrant(grant, repo))).resolves.toBeNull();
  });
});
