import { describe, expect, it } from 'vitest';

import { classifyRegistryHistory } from './verified-current';

describe('Registry history classification', () => {
  it('reads a Registry with a durable head through its current Index', () => {
    expect(classifyRegistryHistory({ durableHead: true, publishedReleases: true, currentPointer: true })).toBe('current');
  });

  it('bootstraps only a Registry that has never published', () => {
    expect(classifyRegistryHistory({ durableHead: false, publishedReleases: false, currentPointer: false })).toBe('empty');
  });

  it.each([
    ['an orphan current pointer', { publishedReleases: false, currentPointer: true }],
    ['published releases', { publishedReleases: true, currentPointer: false }],
  ])('requires a history migration for %s without a durable head', (_label, observed) => {
    expect(() => classifyRegistryHistory({ durableHead: false, ...observed }))
      .toThrow(expect.objectContaining({ code: 'REGISTRY_BOOTSTRAP_REQUIRES_MIGRATION' }));
  });
});
