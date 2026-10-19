import { useEffect, useState } from 'react';

import type { LocalPreviewGraphViewModelV1 } from '@/modules/local-preview/ui/view-model';

import {
  layoutDependencyGraph,
  type DependencyGraphLayout,
} from './dependency-graph-layout';

/**
 * Compute ELK layout in a dedicated Worker and reuse geometry for unchanged topology. Retain the preceding frame
 * while new layout runs to preserve selection and viewport. Return null only before the first layout completes.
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
