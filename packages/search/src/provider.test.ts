import { describe, expect, it, vi } from 'vitest';

import { readRelatedFailures } from '@daoyuan/effect-kit/failure-run';
import {
  createFallbackSearchProvider,
  type SearchProvider,
} from '@daoyuan/search/provider';

function successfulProvider(
  provider: 'orama' | 'substring',
): SearchProvider<string, typeof provider> {
  return {
    preload() {},
    async search() {
      return {
        status: 'success',
        provider,
        hits: [{ key: 'item:1', matchTier: 1, score: 1, provider }],
      };
    },
  };
}

describe('fallback search provider', () => {
  it('keeps a provider instance sticky-degraded after a primary failure', async () => {
    const primaryError = new Error('The index is unreadable');
    const onDegrade = vi.fn();
    const primarySearch = vi.fn(async () => ({
      status: 'unavailable' as const,
      reason: 'provider-failed' as const,
      error: primaryError,
    }));
    const fallback = successfulProvider('substring');
    const fallbackSearch = vi.spyOn(fallback, 'search');
    const provider = createFallbackSearchProvider({
      primary: { preload() {}, search: primarySearch },
      fallback,
      onDegrade,
    });

    const signal = new AbortController().signal;
    for (const query of ['first', 'second']) {
      await expect(provider.search(query, signal)).resolves.toEqual({
        status: 'success',
        provider: 'substring',
        hits: [{ key: 'item:1', matchTier: 1, score: 1, provider: 'substring' }],
      });
    }
    expect(primarySearch).toHaveBeenCalledTimes(1);
    expect(fallbackSearch).toHaveBeenCalledTimes(2);
    expect(onDegrade).toHaveBeenCalledExactlyOnceWith(primaryError);
  });

  it('keeps the primary failure beside the fallback failure and announces no degraded answer', async () => {
    const [primaryError, fallbackError] = [new Error('The index is unreadable'), new Error('The documents are unreadable')];
    const failing = (error: Error): SearchProvider<string, 'orama'> => ({
      preload() {},
      search: async () => ({ status: 'unavailable', reason: 'provider-failed', error }),
    });
    const onDegrade = vi.fn();
    const provider = createFallbackSearchProvider({
      primary: failing(primaryError), fallback: failing(fallbackError), onDegrade,
    });

    await expect(provider.search('query', new AbortController().signal)).resolves.toMatchObject({ error: fallbackError });
    expect(readRelatedFailures(fallbackError)).toEqual([primaryError]);
    expect(onDegrade).not.toHaveBeenCalled();
  });

  it('does not fall back for stale resources or successful empty results', async () => {
    const fallback = successfulProvider('substring');
    const fallbackSearch = vi.spyOn(fallback, 'search');
    const gone = new Error('The resources are gone');
    const stale = createFallbackSearchProvider({
      primary: {
        preload() {},
        async search() {
          return { status: 'unavailable', reason: 'stale-resource', error: gone };
        },
      },
      fallback,
    });
    const empty = createFallbackSearchProvider({
      primary: {
        preload() {},
        async search() {
          return { status: 'success', provider: 'orama', hits: [] };
        },
      },
      fallback,
    });
    const signal = new AbortController().signal;

    expect(await stale.search('query', signal)).toEqual({
      status: 'unavailable',
      reason: 'stale-resource',
      error: gone,
    });
    expect(await empty.search('query', signal)).toEqual({
      status: 'success',
      provider: 'orama',
      hits: [],
    });
    expect(fallbackSearch).not.toHaveBeenCalled();
  });

  it('propagates cancellation without invoking fallback', async () => {
    const controller = new AbortController();
    const reason = new Error('superseded');
    const fallback = successfulProvider('substring');
    const fallbackSearch = vi.spyOn(fallback, 'search');
    const provider = createFallbackSearchProvider({
      primary: {
        preload() {},
        async search(_query, signal) {
          await new Promise<void>((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          });
          return { status: 'success', provider: 'orama', hits: [] };
        },
      },
      fallback,
    });

    const pending = provider.search('query', controller.signal);
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
    expect(fallbackSearch).not.toHaveBeenCalled();
  });
});
