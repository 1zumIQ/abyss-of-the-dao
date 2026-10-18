'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewExplorerMessages } from '@/modules/local-preview/ui/components/explorer-messages';

import { useState } from 'react';

import {
  LocalPreviewSelectedNodeInspector,
} from '@/modules/local-preview/ui/components/LocalPreviewSelectedNodeInspector';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

import { workshopPreviewHeaderStats } from './presentation';
import { WorkshopPreviewGraphSurface } from './WorkshopPreviewGraphSurface';
import styles from './workshop-preview-panel.module.css';

export interface WorkshopPreviewGraphExplorerProps {
  preview: WorkshopPreviewContextValue;
  busy?: boolean;
}

/** Graph/detail controller for the compact preview dock. */
export function WorkshopPreviewGraphExplorer({
  preview,
  busy = false,
}: WorkshopPreviewGraphExplorerProps) {
  const t = useTranslations(localPreviewExplorerMessages);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const inspector = (
    <LocalPreviewSelectedNodeInspector
      applyPackageContentAction={preview.actions.applyPackageContent}
      applySwitchAction={preview.actions.applyDirectSwitch}
      checking={busy || preview.state.analysis.status === 'checking'}
      graph={preview.state.projection.graph}
      loadEntryContentDetail={preview.localDetails.loadEntryContent}
      loadNodeDetail={preview.localDetails.loadNode}
      revision={preview.revision}
      selectedNodeId={selectedNodeId}
      setPackageIntent={preview.actions.setPackageIntent}
    />
  );

  return (
    <>
      <WorkshopPreviewGraphSurface
        active
        compact
        conflictActions={preview.actions}
        headerStats={workshopPreviewHeaderStats(preview.state, t)}
        selectComponent={preview.actions.selectComponent}
        onSelectedNodeIdChange={setSelectedNodeId}
        projection={preview.state.projection}
      />
      {/* Details sit beside the graph in a fixed-height column that paginates its entries. */}
      {selectedNodeId !== null ? (
        <div className={styles.explorerInspector}>{inspector}</div>
      ) : null}
    </>
  );
}
