import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PUBLIC_DIRECTORY_SORT,
  needsCompleteDirectory,
  orderDirectoryItems,
  publicDirectorySorts,
} from './directory-sort';

const items = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta'].map((name) => ({
  packageId: `dlc:daoyuan.${name}`,
}));

function ids(ordered: readonly { packageId: string }[]): string[] {
  return ordered.map(({ packageId }) => packageId);
}

describe('directory sort contract', () => {
  it('defaults to random and only ranks downloads across the complete directory', () => {
    expect(publicDirectorySorts).toContain(DEFAULT_PUBLIC_DIRECTORY_SORT);
    // A directory URL without `sort` selects this default, so shared links depend on it.
    expect(DEFAULT_PUBLIC_DIRECTORY_SORT).toBe('random');
    expect(publicDirectorySorts.filter((sort) => needsCompleteDirectory(sort))).toEqual(['downloads']);
  });

  it('keeps the Registry order for latest', () => {
    const ordered = orderDirectoryItems(items, 'latest', { seed: 7, downloadCounts: null });
    expect(ids(ordered)).toEqual(ids(items));
  });

  it('orders downloads by count and keeps the Registry order for equal counts', () => {
    const countOf: Record<string, number> = {
      'dlc:daoyuan.alpha': 1,
      'dlc:daoyuan.beta': 9,
      'dlc:daoyuan.gamma': 9,
      'dlc:daoyuan.delta': 0,
      'dlc:daoyuan.epsilon': 4,
    };
    const ordered = orderDirectoryItems(items, 'downloads', {
      seed: 0,
      downloadCounts: new Map(items.map(({ packageId }) => [packageId, countOf[packageId] ?? 0])),
    });
    expect(ids(ordered)).toEqual([
      'dlc:daoyuan.beta',
      'dlc:daoyuan.gamma',
      'dlc:daoyuan.epsilon',
      'dlc:daoyuan.alpha',
      'dlc:daoyuan.delta',
      'dlc:daoyuan.zeta',
    ]);
  });

  it('keeps the Registry order until the seed or the download counts are available', () => {
    expect(ids(orderDirectoryItems(items, 'random', { seed: null, downloadCounts: null })))
      .toEqual(ids(items));
    expect(ids(orderDirectoryItems(items, 'downloads', { seed: null, downloadCounts: null })))
      .toEqual(ids(items));
  });
});

describe('directory stable random order', () => {
  const seed = 0x1234_5678;

  it('is a deterministic permutation that ignores the input order', () => {
    const ordered = orderDirectoryItems(items, 'random', { seed, downloadCounts: null });
    expect([...ids(ordered)].sort()).toEqual([...ids(items)].sort());
    expect(ids(orderDirectoryItems([...items].reverse(), 'random', { seed, downloadCounts: null })))
      .toEqual(ids(ordered));
  });

  it('produces a different order for a different seed', () => {
    const first = ids(orderDirectoryItems(items, 'random', { seed: 1, downloadCounts: null }));
    const second = ids(orderDirectoryItems(items, 'random', { seed: 2, downloadCounts: null }));
    expect(first).not.toEqual(second);
  });

  it('preserves the relative random order of a filtered subset', () => {
    const ordered = ids(orderDirectoryItems(items, 'random', { seed, downloadCounts: null }));
    const subset = items.filter(({ packageId }) => packageId !== 'dlc:daoyuan.beta');
    const orderedSubset = ids(orderDirectoryItems(subset, 'random', { seed, downloadCounts: null }));
    expect(orderedSubset).toEqual(ordered.filter((packageId) => packageId !== 'dlc:daoyuan.beta'));
  });
});
