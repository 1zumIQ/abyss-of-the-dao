import { useEffect, useState } from 'react';

import type { LocalPreviewGraphViewModelV1 } from '@/modules/local-preview/ui/view-model';

import {
  layoutDependencyGraph,
  type DependencyGraphLayout,
} from './dependency-graph-layout';

type LayoutEntry = Readonly<{
  graph: LocalPreviewGraphViewModelV1;
  layout: DependencyGraphLayout;
}>;

/**
 * ELK 布局为异步;图规模受 profile 上限约束,主线程计算足够快。
 * 新布局未完成时继续返回上一帧(sticky),保证画布不因投影刷新而卸载,
 * 选择与视口得以保留;首次布局完成前返回 null 由调用方显示加载态。
 */
export function useDependencyGraphLayout(
  graph: LocalPreviewGraphViewModelV1,
): DependencyGraphLayout | null {
  const [entry, setEntry] = useState<LayoutEntry | null>(null);
  useEffect(() => {
    let cancelled = false;
    void layoutDependencyGraph(graph).then((layout) => {
      if (!cancelled) setEntry({ graph, layout });
    });
    return () => {
      cancelled = true;
    };
  }, [graph]);
  return entry?.layout ?? null;
}
