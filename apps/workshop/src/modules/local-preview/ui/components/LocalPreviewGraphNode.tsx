'use client';

import { Badge } from '@daoyuan/ui/badge';
import { cn } from '@daoyuan/ui/cn';
import { Handle, Position, type NodeProps } from '@xyflow/react';

import type { LocalPreviewFlowNodeV1 } from './local-preview-graph-layout';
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

export function LocalPreviewGraphNode({
  data,
  selected,
}: NodeProps<LocalPreviewFlowNodeV1>) {
  const { viewModel, highlighted } = data;
  return (
    <article
      className={cn(styles.previewGraphNode, selected && styles.previewGraphNodeSelected)}
      data-attention={viewModel.attention}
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
      <h3 className={styles.previewGraphNode__title}>{viewModel.title}</h3>
      <ul className={styles.previewGraphNode__statuses} aria-label="节点状态">
        {viewModel.statusLabels.map((label) => (
          <li key={label}>{label}</li>
        ))}
        {viewModel.changedEntryCount > 0 ? (
          <li>{viewModel.changedEntryCount} 个条目变化</li>
        ) : null}
      </ul>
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
