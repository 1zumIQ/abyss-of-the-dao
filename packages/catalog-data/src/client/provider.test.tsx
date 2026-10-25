import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { SWRConfig, useSWRConfig } from 'swr';

import { createWikiCatalogDataConfiguration, WikiCatalogDataProvider } from './provider';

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

  it('leaves immutable revalidation to useSWRImmutable and retries explicit', () => {
    expect(createWikiCatalogDataConfiguration()).toMatchObject({
      shouldRetryOnError: false,
    });
  });
});
