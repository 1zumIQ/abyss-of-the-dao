'use client';

import { useState } from 'react';
import type { ReactNode } from 'react';

import {
  LocalPreviewSelectedNodeInspector,
} from '@/modules/local-preview/ui/components/LocalPreviewSelectedNodeInspector';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

import { workshopPreviewHeaderStats } from './presentation';
import { WorkshopPreviewGraphSurface } from './WorkshopPreviewGraphSurface';

export interface WorkshopPreviewGraphExplorerProps {
  afterGraph?: ReactNode;
  preview: WorkshopPreviewContextValue;
  graphClassName?: string;
  busy?: boolean;
  compact?: boolean;
}

/** Shared graph/detail controller for compact preview containers. */
export function WorkshopPreviewGraphExplorer({
  afterGraph,
  preview,
  graphClassName,
  busy = false,
  compact = false,
}: WorkshopPreviewGraphExplorerProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  return (
    <>
      <WorkshopPreviewGraphSurface
        active
        className={graphClassName}
        compact={compact}
        conflictActions={preview.actions}
        headerStats={workshopPreviewHeaderStats(preview.state)}
        selectComponent={preview.actions.selectComponent}
        onSelectedNodeIdChange={setSelectedNodeId}
        projection={preview.state.projection}
      />
      {afterGraph}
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
