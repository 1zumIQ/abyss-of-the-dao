'use client';

import { useState } from 'react';

import {
  LocalPreviewSelectedNodeInspector,
} from '@/modules/local-preview/ui/components/LocalPreviewSelectedNodeInspector';
import type {
  WorkshopPreviewContextValue,
  WorkshopPreviewRepairOutcome,
} from '@/modules/local-preview/ui/session';

import { workshopPreviewHeaderStats } from './presentation';
import { WorkshopPreviewActions } from './WorkshopPreviewActions';
import { WorkshopPreviewGraphSurface } from './WorkshopPreviewGraphSurface';

export interface WorkshopPreviewGraphExplorerProps {
  preview: WorkshopPreviewContextValue;
  graphClassName?: string;
  busy?: boolean;
  compact?: boolean;
  onRepairFeedback?(outcome: WorkshopPreviewRepairOutcome): void;
}

/** Shared graph/detail controller for the dock and the full preview route. */
export function WorkshopPreviewGraphExplorer({
  preview,
  graphClassName,
  busy = false,
  compact = false,
  onRepairFeedback = () => undefined,
}: WorkshopPreviewGraphExplorerProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  return (
    <>
      <WorkshopPreviewGraphSurface
        active
        className={graphClassName}
        compact={compact}
        headerStats={workshopPreviewHeaderStats(preview.state)}
        installComponent={preview.actions.installComponent}
        onSelectedNodeIdChange={setSelectedNodeId}
        projection={preview.state.projection}
      />
      <WorkshopPreviewActions
        busy={busy}
        onRepairFeedback={onRepairFeedback}
        preview={preview}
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
