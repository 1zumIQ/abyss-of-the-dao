'use client';

import dynamic from 'next/dynamic';

import type { LocalPreviewGraphProps } from '@/modules/local-preview/ui/components';
import type { LocalPreviewProjectionV1 } from '@/modules/local-preview/ui/view-model';

import styles from './workshop-preview-panel.module.css';

const LazyLocalPreviewGraph = dynamic<LocalPreviewGraphProps>(
  () => import('@/modules/local-preview/ui/components')
    .then(({ LocalPreviewGraph }) => LocalPreviewGraph),
  {
    loading: () => (
      <div className={styles.graphLoading} role="status">
        正在加载关系图
      </div>
    ),
    ssr: false,
  },
);

export interface WorkshopPreviewGraphSurfaceProps {
  active: boolean;
  projection: LocalPreviewProjectionV1;
  className?: string;
  onSelectedNodeIdChange?(nodeId: string | null): void;
}

export function WorkshopPreviewGraphSurface({
  active,
  projection,
  className,
  onSelectedNodeIdChange,
}: WorkshopPreviewGraphSurfaceProps) {
  if (!active) return null;
  return (
    <LazyLocalPreviewGraph
      className={className}
      graph={projection.graph}
      onSelectedNodeIdChange={onSelectedNodeIdChange}
      overlay={projection.overlay}
    />
  );
}
