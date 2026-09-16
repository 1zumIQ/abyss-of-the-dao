'use client';

import { useMemo } from 'react';
import { useDocumentShuffleSeed } from '@daoyuan/ui/use-document-shuffle-seed';

import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import {
  orderDirectoryItems,
  type PublicDirectorySort,
} from '@/modules/registry/domain/directory-sort';

/**
 * 目录展示顺序的唯一入口。seed 在 hydration 阶段尚不可用,此时保持 Registry
 * 顺序渲染与服务端一致的 HTML,挂载后再落到本次 document 的稳定随机组合。
 */
export function useDirectorySortedItems<Item extends PublicPackageListItemV1>(
  items: readonly Item[],
  sort: PublicDirectorySort,
  downloadCounts: ReadonlyMap<string, number> | null,
): readonly Item[] {
  const seed = useDocumentShuffleSeed();

  return useMemo(
    () => orderDirectoryItems(items, sort, { seed, downloadCounts }),
    [downloadCounts, items, seed, sort],
  );
}
