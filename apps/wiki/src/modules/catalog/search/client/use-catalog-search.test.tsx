import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useCatalogSearch } from './use-catalog-search';

const search = vi.hoisted(() => vi.fn());
const preload = vi.hoisted(() => vi.fn());

vi.mock('./provider', () => ({
  getWikiCatalogSearchProvider: () => ({ search, preload }),
  resetWikiCatalogSearchProvider: vi.fn(),
}));

const identity = {
  sourceVersion: 'v53' as const,
  generatedAt: '2026-08-01T00:00:00.000Z',
  scope: 'lore' as const,
};
const expectedKeys = ['lore:1', 'lore:2'];

function successfulSearch(key: string) {
  return {
    status: 'success' as const,
    provider: 'substring' as const,
    hits: [{
      key,
      matchTier: 1 as const,
      score: 0,
      provider: 'substring' as const,
    }],
  };
}

describe('useCatalogSearch', () => {
  afterEach(() => {
    search.mockReset();
    preload.mockReset();
  });

  it('keeps the last ready result visible while the next query is pending', async () => {
    let resolveFirst: ((value: ReturnType<typeof successfulSearch>) => void) | undefined;
    let resolveSecond: ((value: ReturnType<typeof successfulSearch>) => void) | undefined;
    search
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveFirst = resolve;
      }))
      .mockImplementationOnce(() => new Promise((resolve) => {
        resolveSecond = resolve;
      }));

    const { result, rerender } = renderHook(
      ({ query }) => useCatalogSearch({
        identity,
        expectedKeys,
        query,
        enabled: true,
      }),
      { initialProps: { query: '境界' } },
    );

    expect(result.current.state).toEqual({ status: 'loading' });

    await act(async () => {
      resolveFirst?.(successfulSearch('lore:1'));
    });
    await waitFor(() => expect(result.current.state).toMatchObject({
      status: 'ready',
      isUpdating: false,
      hits: [expect.objectContaining({ key: 'lore:1' })],
    }));

    rerender({ query: '宗门' });

    expect(result.current.state).toMatchObject({
      status: 'ready',
      isUpdating: true,
      hits: [expect.objectContaining({ key: 'lore:1' })],
    });

    await act(async () => {
      resolveSecond?.(successfulSearch('lore:2'));
    });
    await waitFor(() => expect(result.current.state).toMatchObject({
      status: 'ready',
      isUpdating: false,
      hits: [expect.objectContaining({ key: 'lore:2' })],
    }));
  });
});
