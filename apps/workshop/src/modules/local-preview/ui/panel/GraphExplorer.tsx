'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewExplorerMessages } from '@/modules/local-preview/ui/components/explorer-messages';

import { useMemo, useState } from 'react';

import {
  LocalPreviewSelectedNodeInspector,
} from '@/modules/local-preview/ui/components/LocalPreviewSelectedNodeInspector';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';

import { workshopPreviewHeaderStats } from './presentation';
import { GraphSurface } from './GraphSurface';
import styles from './workshop-preview-panel.module.css';

export interface GraphExplorerProps {
  preview: WorkshopPreviewContextValue;
  busy?: boolean;
}

/** Graph/detail controller for the compact preview dock. */
export function GraphExplorer({
  preview,
  busy = false,
}: GraphExplorerProps) {
  const t = useTranslations(localPreviewExplorerMessages);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const inspectorOpen = selectedNodeId !== null;
  const { card, projection } = preview.state;
  const headerStats = useMemo(
    () => workshopPreviewHeaderStats(card, projection.packages, t),
    [card, projection.packages, t],
  );

  const inspector = (
    <LocalPreviewSelectedNodeInspector
      applyPackageContentAction={preview.actions.applyPackageContent}
      applySwitchAction={preview.actions.applyDirectSwitch}
      checking={busy || preview.state.analysis.status === 'checking'}
      graph={projection.graph}
      loadEntryContentDetail={preview.localDetails.loadEntryContent}
      loadNodeDetail={preview.localDetails.loadNode}
      revision={preview.revision}
      selectedNodeId={selectedNodeId}
      setPackageIntent={preview.actions.setPackageIntent}
    />
  );

  return (
    <>
      <GraphSurface
        active
        compact
        conflictActions={preview.actions}
        headerStats={headerStats}
        selectComponent={preview.actions.selectComponent}
        onSelectedNodeIdChange={setSelectedNodeId}
        projection={projection}
      />
      {/* Details sit beside the graph in a fixed-height column that paginates its entries. */}
      <div
        aria-hidden={!inspectorOpen}
        className={styles.explorerInspector}
        data-open={inspectorOpen}
        inert={!inspectorOpen}
      >
        {inspectorOpen ? inspector : null}
      </div>
    </>
  );
}
