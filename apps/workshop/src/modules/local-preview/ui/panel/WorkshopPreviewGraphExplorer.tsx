'use client';

import { useState } from 'react';

import { LocalPreviewSelectedNodeInspector } from '@/modules/local-preview/ui/components';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

import { WorkshopPreviewGraphSurface } from './WorkshopPreviewGraphSurface';

export interface WorkshopPreviewGraphExplorerProps {
  preview: WorkshopPreviewContextValue;
  graphClassName?: string;
}

/** Shared graph/detail controller for the dock and the full preview route. */
export function WorkshopPreviewGraphExplorer({
  preview,
  graphClassName,
}: WorkshopPreviewGraphExplorerProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  return (
    <>
      <WorkshopPreviewGraphSurface
        active
        className={graphClassName}
        onSelectedNodeIdChange={setSelectedNodeId}
        projection={preview.state.projection}
      />
      <LocalPreviewSelectedNodeInspector
        applyPackageContentAction={preview.actions.applyPackageContent}
        applySwitchAction={preview.actions.applyDirectSwitch}
        checking={preview.state.analysis.status === 'checking'}
        graph={preview.state.projection.graph}
        loadEntryContentDetail={preview.localDetails.loadEntryContent}
        loadNodeDetail={preview.localDetails.loadNode}
        revision={preview.revision}
        selectedNodeId={selectedNodeId}
        setPackageIntent={preview.actions.setPackageIntent}
      />
    </>
  );
}
