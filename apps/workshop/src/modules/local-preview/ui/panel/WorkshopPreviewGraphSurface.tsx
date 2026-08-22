'use client';

import dynamic from 'next/dynamic';

import type {
  LocalPreviewGraphHeaderStat,
  LocalPreviewGraphProps,
} from '@/modules/local-preview/ui/components/LocalPreviewGraphSurface';
import type { LocalPreviewProjectionV2 } from '@/modules/local-preview/ui/view-model';

import styles from './workshop-preview-panel.module.css';

const LazyLocalPreviewGraph = dynamic<LocalPreviewGraphProps>(
  () => import('@/modules/local-preview/ui/components/LocalPreviewGraphSurface')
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
  projection: LocalPreviewProjectionV2;
  className?: string;
  compact?: boolean;
  headerStats?: readonly LocalPreviewGraphHeaderStat[];
  installComponent?: LocalPreviewGraphProps['installComponent'];
  onSelectedNodeIdChange?(nodeId: string | null): void;
  renderOverlay?: boolean;
}

export function WorkshopPreviewGraphSurface({
  active,
  projection,
  className,
  compact = false,
  headerStats = [],
  installComponent,
  onSelectedNodeIdChange,
  renderOverlay = true,
}: WorkshopPreviewGraphSurfaceProps) {
  if (!active) return null;
  return (
    <LazyLocalPreviewGraph
      className={className}
      compact={compact}
      graph={projection.graph}
      headerStats={headerStats}
      installComponent={installComponent}
      onSelectedNodeIdChange={onSelectedNodeIdChange}
      overlay={projection.overlay}
      renderOverlay={renderOverlay}
    />
  );
}
