'use client';

import { cn } from '@daoyuan/ui/cn';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type EdgeProps,
} from '@xyflow/react';

import type { LocalPreviewGraphEdgeViewModelV2 } from '@/modules/local-preview/ui/view-model';

import type { LocalPreviewFlowEdgeV1 } from './local-preview-graph-layout';
import styles from './local-preview-visuals.module.css';

function primaryRelationLabel(
  viewModel: LocalPreviewGraphEdgeViewModelV2,
): string {
  if (viewModel.attention === 'conflict') return '存在冲突';
  if (viewModel.attention === 'blocked') {
    return viewModel.statusLabels.includes('依赖形成循环')
      ? '依赖形成循环'
      : '需要处理';
  }
  if (viewModel.attention === 'warning') {
    return viewModel.verification === 'core-unverified'
      ? '角色卡关系待确认'
      : '关系待确认';
  }
  return viewModel.statusLabels[0] ?? (
    viewModel.kind === 'dependency' ? '依赖关系' : '冲突关系'
  );
}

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
  const highlighted = Boolean(data.highlighted || selected);

  return (
    <>
      <BaseEdge
        className={cn(
          styles.previewGraphEdge,
          viewModel.kind === 'conflict' && styles.previewGraphEdgeConflict,
          viewModel.change === 'added' && styles.previewGraphEdgeAdded,
          viewModel.change === 'removed' && styles.previewGraphEdgeRemoved,
          highlighted && styles.previewGraphEdgeHighlighted,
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
            highlighted && styles.previewGraphEdge__labelHighlighted,
          )}
          data-attention={viewModel.attention}
          data-kind={viewModel.kind}
          style={{
            transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
          }}
        >
          {primaryRelationLabel(viewModel)}
        </span>
      </EdgeLabelRenderer>
    </>
  );
}
