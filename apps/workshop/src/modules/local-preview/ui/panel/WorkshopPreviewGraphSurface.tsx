'use client';

import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage } from '@daoyuan/i18n/react';
import { localPreviewExplorerMessages } from '@/modules/local-preview/ui/components/explorer-messages';

import dynamic from 'next/dynamic';
import { useCallback } from 'react';

import type {
  LocalPreviewGraphConflictAction,
  LocalPreviewGraphHeaderStat,
  LocalPreviewGraphProps,
} from '@/modules/local-preview/ui/components/LocalPreviewGraph';
import type {
  WorkshopPreviewActions,
} from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import type { LocalPreviewProjectionV1 } from '@/modules/local-preview/ui/view-model';

import styles from './workshop-preview-panel.module.css';

const LazyLocalPreviewGraph = dynamic<LocalPreviewGraphProps>(
  () => import('@/modules/local-preview/ui/components/LocalPreviewGraph')
    .then(({ LocalPreviewGraph }) => LocalPreviewGraph),
  {
    loading: () => (
      <div className={styles.graphLoading} role="status">
        <LocalizedMessage message={selectMessage(localPreviewExplorerMessages, 'loading_graph')} /></div>
    ),
    ssr: false,
  },
);

export interface WorkshopPreviewGraphSurfaceProps {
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
  renderOverlay?: boolean;
}

export function WorkshopPreviewGraphSurface({
  active,
  projection,
  className,
  compact = false,
  headerStats = [],
  selectComponent,
  conflictActions,
  onSelectedNodeIdChange,
  renderOverlay = true,
}: WorkshopPreviewGraphSurfaceProps) {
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
      overlay={projection.overlay}
      renderOverlay={renderOverlay}
    />
  );
}
