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

  it('leaves immutable revalidation to useSWRImmutable and retries explicit', () => {
    expect(createWikiCatalogDataConfiguration()).toMatchObject({
      shouldRetryOnError: false,
    });
  });
});
