import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SWRConfig, useSWRConfig } from 'swr';
import useSWRImmutable from 'swr/immutable';

import { WikiCatalogDataProvider } from './provider';

afterEach(() => vi.useRealTimers());

describe('Wiki catalog SWR provider policy', () => {
  it('uses an isolated cache for each mounted provider', () => {
    const parentCache = new Map();
    function wrapper({ children }: { children: ReactNode }) {
      return (
        <SWRConfig value={{ provider: () => parentCache }}>
          <WikiCatalogDataProvider>{children}</WikiCatalogDataProvider>
        </SWRConfig>
      );
    }
    const first = renderHook(() => useSWRConfig().cache, { wrapper });
    const second = renderHook(() => useSWRConfig().cache, { wrapper });

    first.result.current.set('catalog-resource', { data: 'first provider data' });

    expect(first.result.current.get('catalog-resource')).toEqual({ data: 'first provider data' });
    expect(second.result.current.get('catalog-resource')).toBeUndefined();
    expect(parentCache.has('catalog-resource')).toBe(false);
  });

  it('does not automatically retry a failed immutable resource', async () => {
    vi.useFakeTimers();
    const error = new Error('Catalog resource unavailable');
    const fetcher = vi.fn(async () => { throw error; });
    const { result } = renderHook(() => useSWRImmutable('catalog-resource', fetcher).error, {
      wrapper: WikiCatalogDataProvider,
    });

    await act(() => vi.advanceTimersByTimeAsync(60_000));

    expect(result.current).toBe(error);
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
