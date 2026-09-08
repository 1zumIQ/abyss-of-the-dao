import type { NodeProps } from '@xyflow/react';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import {
  ArrowUpCircle,
  ArrowUpDown,
  Minus,
  Package,
  Plus,
  Puzzle,
  Settings2,
  Trash2,
  Unlink,
} from 'lucide-react';

import type { DependencyGraphFlowNode } from './dependency-graph-layout';
import styles from './dependency-graph.module.css';

const kindIcons = Object.freeze({
  component: Puzzle,
  package: Package,
});

const kindTags = Object.freeze({
  component: '组件',
  dlc: 'DLC',
  mod: 'MOD',
});

const changeIcons = {
  added: Plus,
  removed: Minus,
  'version-changed': ArrowUpDown,
  'settings-changed': Settings2,
} as const;

/**
 * 紧凑节点:单行标题 + 单行元信息。attention/change/未解析依赖全部用
 * 图标与颜色编码,完整语义由 ariaLabel(视图模型 accessibleText)承载。
 */
export function DependencyGraphNode({
  data,
  selected,
}: NodeProps<DependencyGraphFlowNode>) {
  const { viewModel, highlighted, unresolvedCount, dimmed } = data;
  const KindIcon = kindIcons[viewModel.kind];
  const ChangeIcon = viewModel.change === 'preserved'
    ? null
    : changeIcons[viewModel.change];
  const version = viewModel.versions.proposed ?? viewModel.versions.actual;
  const runtimeOk = (viewModel.runtimeStatus.proposed ?? viewModel.runtimeStatus.actual)
    === 'enabled';
  return (
    <div
      className={styles.dependencyGraphNode}
      data-attention={viewModel.attention}
      data-change={viewModel.change}
      data-dimmed={dimmed || undefined}
      data-highlighted={highlighted || undefined}
      data-has-action={data.conflictAction !== null || undefined}
      data-selected={selected || undefined}
      title={viewModel.accessibleText}
    >
      <span className={styles.dependencyGraphNode__body}>
        <span className={styles.dependencyGraphNode__head}>
          <span
            aria-hidden
            className={styles.dependencyGraphNode__status}
            data-attention={viewModel.attention}
            data-tone={runtimeOk ? 'ok' : undefined}
          />
          <KindIcon aria-hidden className={styles.dependencyGraphNode__kind} size={13} />
          <span className={styles.dependencyGraphNode__title}>{viewModel.title}</span>
        </span>
        <span className={styles.dependencyGraphNode__meta}>
          <span className={styles.dependencyGraphNode__tag}>
            {viewModel.kind === 'package' && viewModel.packageType
              ? kindTags[viewModel.packageType]
              : kindTags.component}
          </span>
          {ChangeIcon ? (
            <span className={styles.dependencyGraphNode__change} data-change={viewModel.change}>
              <ChangeIcon aria-hidden size={10} />
            </span>
          ) : null}
          {version ? (
            <span className={styles.dependencyGraphNode__version} data-change={viewModel.change}>
              v{version}
            </span>
          ) : null}
          {unresolvedCount > 0 ? (
            <span className={styles.dependencyGraphNode__unresolved}>
              <Unlink aria-hidden size={10} />
              {unresolvedCount}
            </span>
          ) : null}
          {viewModel.availableUpdateVersion ? (
            <span
              aria-label={`可更新至 v${viewModel.availableUpdateVersion}`}
              className={styles.dependencyGraphNode__update}
              role="img"
              title={`可更新至 v${viewModel.availableUpdateVersion}`}
            >
              <ArrowUpCircle aria-hidden size={10} />
              可更新
            </span>
          ) : null}
        </span>
      </span>
      {data.conflictAction ? (
        <Button
          aria-busy={data.conflictAction.pending || undefined}
          aria-label={data.conflictAction.label}
          className={cn('nodrag', 'nopan', styles.dependencyGraphNode__action)}
          disabled={data.conflictAction.disabled}
          onClick={(event) => {
            event.stopPropagation();
            data.conflictAction?.run();
          }}
          onKeyDown={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
          size="icon"
          title={data.conflictAction.label}
          type="button"
          variant="destructive"
        >
          <Trash2 aria-hidden />
        </Button>
      ) : null}
    </div>
  );
}
