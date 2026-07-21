'use client';

import { cn } from '@daoyuan/ui/cn';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type EdgeProps,
} from '@xyflow/react';

import type { LocalPreviewFlowEdgeV1 } from './local-preview-graph-layout';
import styles from './local-preview-visuals.module.css';

export function LocalPreviewGraphEdge({
  id,
  data,
  interactionWidth,
  markerEnd,
  selected,
  sourceX,
  sourceY,
  sourcePosition,
  targetX,
  targetY,
  targetPosition,
}: EdgeProps<LocalPreviewFlowEdgeV1>) {
  const [path, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 12,
    offset: 24,
  });
  const viewModel = data?.viewModel;
  if (!viewModel) return null;

  return (
    <>
      <BaseEdge
        className={cn(
          styles.previewGraphEdge,
          viewModel.kind === 'conflict' && styles.previewGraphEdgeConflict,
          viewModel.change === 'added' && styles.previewGraphEdgeAdded,
          viewModel.change === 'removed' && styles.previewGraphEdgeRemoved,
          (data.highlighted || selected) && styles.previewGraphEdgeHighlighted,
        )}
        id={id}
        interactionWidth={interactionWidth}
        markerEnd={markerEnd}
        path={path}
      />
      <EdgeLabelRenderer>
        <span
          aria-hidden="true"
          className={cn(
            styles.previewGraphEdge__label,
            (data.highlighted || selected) && styles.previewGraphEdge__labelHighlighted,
          )}
          data-attention={viewModel.attention}
          data-kind={viewModel.kind}
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
          }}
        >
          {viewModel.statusLabels[0]}
        </span>
      </EdgeLabelRenderer>
    </>
  );
}
