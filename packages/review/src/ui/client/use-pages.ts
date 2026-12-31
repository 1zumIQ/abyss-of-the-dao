import { useState } from 'react';

/** A loaded list in pages, with the props of the pager under it. */
export function usePages<Item>(items: readonly Item[], pageSize: number) {
  const [page, setPage] = useState(0);
  const offset = page * pageSize;
  const end = Math.min(offset + pageSize, items.length);
  return {
    items: items.slice(offset, end),
    pager: {
      currentEnd: end,
      nextOffset: end < items.length ? end : null,
      onNext: () => { setPage(page + 1); },
      onPrevious: () => { setPage(page - 1); },
      pending: false,
      previousAvailable: page > 0,
      totalCount: items.length,
    },
  };
}
