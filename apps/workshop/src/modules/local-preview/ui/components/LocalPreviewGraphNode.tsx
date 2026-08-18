'use client';

import { Badge } from '@daoyuan/ui/badge';
import { cn } from '@daoyuan/ui/cn';
import { Handle, Position, type NodeProps } from '@xyflow/react';

import type { LocalPreviewFlowNodeV1 } from './local-preview-graph-layout';
import {
  LocalPreviewStatusPoint,
  type LocalPreviewStatusPointTone,
} from './LocalPreviewStatusPoint';
import styles from './local-preview-visuals.module.css';

function kindLabel(node: LocalPreviewFlowNodeV1['data']['viewModel']): string {
  if (node.kind === 'component') return '组件';
  return node.packageType === 'dlc' ? 'DLC' : 'MOD';
}

function versionLabel(
  actual: string | null,
  proposed: string | null,
): string {
  if (actual === null && proposed === null) return '版本待确认';
  if (actual === null) return `未安装 → v${proposed}`;
  if (proposed === null) return `v${actual} → 移除`;
  if (actual === proposed) return `v${proposed}`;
  return `v${actual} → v${proposed}`;
}

function nodeState(
  node: LocalPreviewFlowNodeV1['data']['viewModel'],
): Readonly<{ label: string; tone: LocalPreviewStatusPointTone }> {
  if (
    node.membership.proposed === false
    || node.enabled.proposed === false
    || node.activity.proposed === 'inactive'
  ) {
    return {
      label: node.membership.proposed === false ? '移除' : '停用',
      tone: 'negative',
    };
  }
  if (
    node.membership.proposed === true
    && node.enabled.proposed !== null
    && node.activity.proposed === 'active'
  ) {
    return { label: '已启用', tone: 'positive' };
  }
  return { label: '状态待确认', tone: 'neutral' };
}

export function LocalPreviewGraphNode({
  data,
  selected,
}: NodeProps<LocalPreviewFlowNodeV1>) {
  const { viewModel, highlighted } = data;
  const state = nodeState(viewModel);
  const secondaryStatusLabels = viewModel.statusLabels.slice(1);
  return (
    <article
      className={cn(styles.previewGraphNode, selected && styles.previewGraphNodeSelected)}
      data-attention={viewModel.attention}
      data-application-effect={viewModel.applicationEffect}
      data-change={viewModel.change}
      data-highlighted={highlighted || undefined}
      data-kind={viewModel.kind}
    >
      <Handle
        aria-hidden="true"
        className={styles.previewGraphNode__handle}
        id="target"
        isConnectable={false}
        position={Position.Left}
        type="target"
      />
      <div className={styles.previewGraphNode__head}>
        <div className={styles.previewGraphNode__meta}>
          <Badge
            className={styles.previewGraphNode__kind}
            variant={viewModel.kind === 'component' ? 'secondary' : 'outline'}
          >
            {kindLabel(viewModel)}
          </Badge>
          <span className={styles.previewGraphNode__version}>
            {versionLabel(viewModel.versions.actual, viewModel.versions.proposed)}
          </span>
        </div>
        <ul className={styles.previewGraphNode__statuses} aria-label="节点状态">
          <li>
            <LocalPreviewStatusPoint
              className={styles.previewGraphNode__statePoint}
              label={state.label}
              tone={state.tone}
            />
          </li>
          {viewModel.applicationEffect === 'remove' ? (
            <li>
              <Badge
                className={cn(
                  styles.previewGraphNode__status,
                  styles.previewGraphNode__applicationEffect,
                )}
                variant="outline"
              >
                应用后移除
              </Badge>
            </li>
          ) : null}
          {secondaryStatusLabels.map((label) => (
            <li key={label}>
              <Badge
                className={styles.previewGraphNode__status}
                variant={viewModel.attention === 'blocked' || viewModel.attention === 'conflict'
                  ? 'destructive'
                  : 'outline'}
              >
                {label}
              </Badge>
            </li>
          ))}
        </ul>
      </div>
      <div className={styles.previewGraphNode__titleRow}>
        <h3 className={styles.previewGraphNode__title}>{viewModel.title}</h3>
        {viewModel.changedEntryCount > 0 ? (
          <Badge className={styles.previewGraphNode__status} variant="secondary">
            {viewModel.changedEntryCount} 个条目变化
          </Badge>
        ) : null}
      </div>
      <Handle
        aria-hidden="true"
        className={styles.previewGraphNode__handle}
        id="source"
        isConnectable={false}
        position={Position.Right}
        type="source"
      />
    </article>
  );
}
