/** @vitest-environment jsdom */

import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getOrCreateDocumentShuffleSeed } from '@daoyuan/ui/stable-random';

import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import { orderDirectoryItems } from '@/modules/registry/domain/directory-sort';

import { useDirectorySortedItems } from './use-directory-sort';

const items = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta'].map((name) => ({
  packageId: `dlc:daoyuan.${name}`,
} as PublicPackageListItemV1));

function ids(ordered: readonly PublicPackageListItemV1[]): string[] {
  return ordered.map(({ packageId }) => packageId);
}

describe('directory sorted items', () => {
  it('orders random items by the document seed and keeps that order across renders', () => {
    const seed = getOrCreateDocumentShuffleSeed(document, () => 0x0bad_c0de);
    let currentItems = items;
    const view = renderHook(() => useDirectorySortedItems(currentItems, 'random', null));
    const expected = ids(orderDirectoryItems(items, 'random', { seed, downloadCounts: null }));
    expect(ids(view.result.current)).toEqual(expected);

    // An equivalent replacement array keeps the same order determined only by seed and package ID.
    currentItems = items.map((item) => ({ ...item }));
    view.rerender();
    expect(ids(view.result.current)).toEqual(expected);
  });

  it('reacts to arriving download counts and sort changes without remounting', () => {
    let sort: 'latest' | 'downloads' = 'latest';
    let counts: ReadonlyMap<string, number> | null = null;
    const view = renderHook(() => useDirectorySortedItems(items, sort, counts));
    expect(ids(view.result.current)).toEqual(ids(items));

    sort = 'downloads';
    view.rerender();
    expect(ids(view.result.current)).toEqual(ids(items));

    counts = new Map([
      ['dlc:daoyuan.alpha', 1],
      ['dlc:daoyuan.beta', 5],
    ]);
    view.rerender();
    expect(ids(view.result.current)[0]).toBe('dlc:daoyuan.beta');

    counts = new Map([...counts, ['dlc:daoyuan.gamma', 20]]);
    view.rerender();
    expect(ids(view.result.current)[0]).toBe('dlc:daoyuan.gamma');

    sort = 'latest';
    view.rerender();
    expect(ids(view.result.current)).toEqual(ids(items));
  });
});
