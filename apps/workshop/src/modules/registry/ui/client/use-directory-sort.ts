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

/**
 * 展示顺序是否尚未就绪:document seed 就绪前(服务端与 hydration 阶段)无法给
 * 出最终随机顺序,界面应当呈现加载态而不是一版注定被替换的顺序。判定必须与
 * 排序词无关:ISR 壳对排序无感知,水合帧只有同样输出骨架才不会失配。
 */
export function useDirectoryOrderPending(): boolean {
  const seed = useDocumentShuffleSeed();

  return seed === null;
}
