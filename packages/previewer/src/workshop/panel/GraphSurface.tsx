'use client';

import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import { localPreviewExplorerMessages } from '@daoyuan/previewer/ui/explorer-messages';

import dynamic from 'next/dynamic';
import { memo, useCallback } from 'react';

import type {
  LocalPreviewGraphConflictAction,
  LocalPreviewGraphHeaderStat,
  LocalPreviewGraphProps,
} from '@daoyuan/previewer/ui/components/LocalPreviewGraph';
import type {
  WorkshopPreviewActions,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import type { LocalPreviewProjectionV1 } from '@daoyuan/previewer/view-model';

import styles from './workshop-preview-panel.module.css';

const LazyLocalPreviewGraph = dynamic<LocalPreviewGraphProps>(
  () => import('@daoyuan/previewer/ui/components/LocalPreviewGraph')
    .then(({ LocalPreviewGraph }) => LocalPreviewGraph),
  {
    loading: () => (
      <div className={styles.graphLoading} role="status">
        <LocalizedMessage message={selectMessage(localPreviewExplorerMessages, 'loading_graph')} /></div>
    ),
    ssr: false,
  },
);

export interface GraphSurfaceProps {
  active: boolean;
  projection: LocalPreviewProjectionV1;
  className?: string;
  compact?: boolean;
  headerStats?: readonly LocalPreviewGraphHeaderStat[];
  selectComponent?: LocalPreviewGraphProps['selectComponent'];
  conflictActions?: Pick<
    WorkshopPreviewActions,
    'applyDirectSwitch' | 'setPackageIntent'
  >;
  onSelectedNodeIdChange?(nodeId: string | null): void;
  /** Node selected when the graph mounts, such as a selection the host restored. */
  initialSelectedNodeId?: string | null;
  renderOverlay?: boolean;
}

export const GraphSurface = memo(function GraphSurface({
  active,
  projection,
  className,
  compact = false,
  headerStats,
  selectComponent,
  conflictActions,
  onSelectedNodeIdChange,
  initialSelectedNodeId,
  renderOverlay = true,
}: GraphSurfaceProps) {
  const onConflictAction = useCallback((
    action: LocalPreviewGraphConflictAction,
  ): Promise<boolean> => {
    if (!conflictActions) return Promise.resolve(false);
    if (action.kind === 'deactivate-component') {
      return conflictActions.applyDirectSwitch({
        kind: 'set-owner-activation',
        target: { kind: 'component', id: action.componentId },
        enabled: false,
      });
    }
    return conflictActions.setPackageIntent(
      action.packageId,
      action.kind === 'remove-package'
        ? { operation: 'remove' }
        : { operation: 'clear' },
    );
  }, [conflictActions]);

  if (!active) return null;
  return (
    <LazyLocalPreviewGraph
      className={className}
      compact={compact}
      graph={projection.graph}
      headerStats={headerStats}
      onConflictAction={conflictActions ? onConflictAction : undefined}
      selectComponent={selectComponent}
      onSelectedNodeIdChange={onSelectedNodeIdChange}
      initialSelectedNodeId={initialSelectedNodeId}
      overlay={projection.overlay}
      renderOverlay={renderOverlay}
    />
  );
});
