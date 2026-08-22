import { useEffect, useState } from 'react';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphViewModelV2,
} from '@/modules/local-preview/ui/view-model';

import {
  layoutDependencyGraph,
  type DependencyGraphLayout,
} from './dependency-graph-layout';

type LayoutEntry = Readonly<{
  graph: LocalPreviewGraphViewModelV2;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  layout: DependencyGraphLayout;
}>;

/**
 * ELK 布局为异步;图规模受 profile 上限约束,主线程计算足够快。
 * 输入变化时旧结果立即作废(返回 null 由调用方显示加载态),
 * 新结果在布局完成后到达。
 */
export function useDependencyGraphLayout(
  graph: LocalPreviewGraphViewModelV2,
  overlay: LocalPreviewDiagnosticOverlayViewModelV1,
): DependencyGraphLayout | null {
  const [entry, setEntry] = useState<LayoutEntry | null>(null);
  useEffect(() => {
    let cancelled = false;
    void layoutDependencyGraph(graph, overlay).then((layout) => {
      if (!cancelled) setEntry({ graph, overlay, layout });
    });
    return () => {
      cancelled = true;
    };
  }, [graph, overlay]);
  return entry !== null && entry.graph === graph && entry.overlay === overlay
    ? entry.layout
    : null;
}
