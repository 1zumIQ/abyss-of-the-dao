'use client';

import { cn } from '@daoyuan/ui/cn';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type EdgeProps,
} from '@xyflow/react';

import type { LocalPreviewGraphEdgeViewModelV1 } from '@/modules/local-preview/ui/view-model';

import type { LocalPreviewFlowEdgeV1 } from './local-preview-graph-layout';
import styles from './local-preview-visuals.module.css';

function primaryRelationLabel(
  viewModel: LocalPreviewGraphEdgeViewModelV1,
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

function InactiveRelationMark({
  highlighted,
  labelX,
  labelY,
}: Readonly<{
  highlighted: boolean;
  labelX: number;
  labelY: number;
}>) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        styles.previewGraphEdge__inactiveMark,
        highlighted && styles.previewGraphEdge__inactiveMarkHighlighted,
      )}
      style={{
        transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
      }}
    >
      <svg aria-hidden="true" viewBox="0 0 20 20">
        <path d="M5.25 5.25 14.75 14.75M14.75 5.25 5.25 14.75" />
      </svg>
    </span>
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
  const inactive = viewModel.activity.proposed === 'inactive';
  const highlighted = Boolean(data.highlighted || selected);

  return (
    <>
      <BaseEdge
        className={cn(
          styles.previewGraphEdge,
          viewModel.kind === 'conflict' && styles.previewGraphEdgeConflict,
          viewModel.change === 'added' && styles.previewGraphEdgeAdded,
          viewModel.change === 'removed' && styles.previewGraphEdgeRemoved,
          inactive && styles.previewGraphEdgeInactive,
          highlighted && styles.previewGraphEdgeHighlighted,
        )}
        id={id}
        interactionWidth={interactionWidth}
        markerEnd={inactive ? undefined : markerEnd}
        path={path}
      />
      <EdgeLabelRenderer>
        {inactive ? (
          <InactiveRelationMark
            highlighted={highlighted}
            labelX={labelX}
            labelY={labelY}
          />
        ) : (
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
        )}
      </EdgeLabelRenderer>
    </>
  );
}
