import { useEffect, useState } from 'react';

import type { LocalPreviewGraphViewModelV1 } from '@/modules/local-preview/ui/view-model';

import {
  layoutDependencyGraph,
  type DependencyGraphLayout,
} from './dependency-graph-layout';

/**
 * ELK 在独立 Worker 中计算，状态刷新复用相同拓扑的几何结果。
 * 新布局未完成时继续返回上一帧(sticky),保证画布不因投影刷新而卸载,
 * 选择与视口得以保留;首次布局完成前返回 null 由调用方显示加载态。
 */
export function useDependencyGraphLayout(
  graph: LocalPreviewGraphViewModelV1,
): DependencyGraphLayout | null {
  const [layout, setLayout] = useState<DependencyGraphLayout | null>(null);
  useEffect(() => {
    let cancelled = false;
    void layoutDependencyGraph(graph).then((nextLayout) => {
      if (!cancelled) setLayout(nextLayout);
    });
    return () => {
      cancelled = true;
    };
  }, [graph]);
  return layout;
}
