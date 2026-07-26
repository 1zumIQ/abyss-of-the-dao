import { describe, expect, it } from 'vitest';

import { createWikiCatalogDataConfiguration } from './provider';

describe('Wiki catalog SWR provider policy', () => {
  it('uses an isolated cache for each mounted provider', () => {
    const firstProvider = createWikiCatalogDataConfiguration().provider;
    const secondProvider = createWikiCatalogDataConfiguration().provider;

    expect(firstProvider).toBeTypeOf('function');
    expect(secondProvider).toBeTypeOf('function');
    expect(firstProvider?.(new Map())).not.toBe(secondProvider?.(new Map()));
  });

  it('keeps versioned catalog resources immutable by default', () => {
    expect(createWikiCatalogDataConfiguration()).toMatchObject({
      refreshInterval: 0,
      refreshWhenHidden: false,
      refreshWhenOffline: false,
      revalidateIfStale: false,
      revalidateOnFocus: false,
      revalidateOnReconnect: false,
      shouldRetryOnError: false,
    });
  });
});
