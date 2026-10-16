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

export interface WorkshopPreviewGraphExplorerProps {
  preview: WorkshopPreviewContextValue;
  busy?: boolean;
  compact?: boolean;
}

/** Shared graph/detail controller for compact preview containers. */
export function WorkshopPreviewGraphExplorer({
  preview,
  busy = false,
  compact = false,
}: WorkshopPreviewGraphExplorerProps) {
  const t = useTranslations(localPreviewExplorerMessages);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  return (
    <>
      <WorkshopPreviewGraphSurface
        active
        compact={compact}
        conflictActions={preview.actions}
        headerStats={workshopPreviewHeaderStats(preview.state, t)}
        selectComponent={preview.actions.selectComponent}
        onSelectedNodeIdChange={setSelectedNodeId}
        projection={preview.state.projection}
      />
      {!compact || selectedNodeId !== null ? (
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
      ) : null}
    </>
  );
}
