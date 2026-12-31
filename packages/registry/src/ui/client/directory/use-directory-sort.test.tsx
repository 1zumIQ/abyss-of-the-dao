/** @vitest-environment jsdom */

import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { getOrCreateDocumentShuffleSeed } from '@daoyuan/ui/stable-random';

import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import { orderDirectoryItems, type PublicDirectorySort } from '@daoyuan/registry/domain/directory-sort';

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

  it('preserves the masonry order reference as counts arrive under random sorting', () => {
    const view = renderSorted('random', null);
    const order = view.result.current;

    view.rerender({ sort: 'random', counts: new Map([['dlc:daoyuan.alpha', 5]]) });

    expect(view.result.current).toBe(order);
  });

  /** Renders the hook under props the case can change, without remounting. */
  function renderSorted(sort: PublicDirectorySort, counts: ReadonlyMap<string, number> | null) {
    const initialProps = { sort, counts };
    return renderHook(
      (props: typeof initialProps) => useDirectorySortedItems(items, props.sort, props.counts),
      { initialProps },
    );
  }

  it('keeps the incoming order for downloads until counts arrive', () => {
    const view = renderSorted('latest', null);

    view.rerender({ sort: 'downloads', counts: null });

    expect(ids(view.result.current)).toEqual(ids(items));
  });

  it('reorders by downloads as counts arrive', () => {
    const view = renderSorted('downloads', null);

    view.rerender({ sort: 'downloads', counts: new Map([['dlc:daoyuan.alpha', 1], ['dlc:daoyuan.beta', 5]]) });
    expect(ids(view.result.current)[0]).toBe('dlc:daoyuan.beta');
    view.rerender({ sort: 'downloads', counts: new Map([
      ['dlc:daoyuan.alpha', 1], ['dlc:daoyuan.beta', 5], ['dlc:daoyuan.gamma', 20],
    ]) });

    expect(ids(view.result.current)[0]).toBe('dlc:daoyuan.gamma');
  });

  it('returns to the incoming order when switching back to latest', () => {
    const counts = new Map([['dlc:daoyuan.beta', 5]]);
    const view = renderSorted('downloads', counts);

    view.rerender({ sort: 'latest', counts });

    expect(ids(view.result.current)).toEqual(ids(items));
  });
});
