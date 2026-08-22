import type { DependencyGraphFlowEdge } from './dependency-graph-layout';
import styles from './dependency-graph.module.css';

export type DependencyGraphEdgeTooltip = Readonly<{
  title: string;
  lines: readonly string[];
}>;

const satisfactionLabels = Object.freeze({
  satisfied: '已满足',
  unsatisfied: '版本范围不满足',
  conflicting: '存在冲突',
  unverified: '尚未验证',
} as const);

const changeLabels = Object.freeze({
  added: '新增关系',
  removed: '已移除',
  changed: '声明已变更',
} as const);

/** 悬停/选中边时的按需详情,替代旧实现常驻边标签的信息职能。 */
export function dependencyGraphEdgeTooltip(
  data: DependencyGraphFlowEdge['data'],
): DependencyGraphEdgeTooltip {
  const { viewModel, sourceTitle, targetTitle } = data!;
  const lines: string[] = [];
  const range = viewModel.declarations.proposed[0]?.range
    ?? viewModel.declarations.actual[0]?.range
    ?? null;
  lines.push(range
    ? `${viewModel.kind === 'conflict' ? '冲突' : '依赖'} ${range}`
    : (viewModel.kind === 'conflict' ? '冲突' : '依赖'));
  const satisfaction = viewModel.satisfaction.proposed;
  if (satisfaction !== 'absent' && viewModel.attention === 'none') {
    lines.push(satisfactionLabels[satisfaction]);
  }
  if (viewModel.attention !== 'none' && viewModel.statusLabels.length > 0) {
    lines.push(viewModel.statusLabels.join('；'));
  }
  if (viewModel.change !== 'preserved') {
    lines.push(changeLabels[viewModel.change]);
  }
  return Object.freeze({
    title: `${sourceTitle} → ${targetTitle}`,
    lines: Object.freeze(lines),
  });
}

export function DependencyGraphTooltip({
  tooltip,
  x,
  y,
  below,
}: Readonly<{
  tooltip: DependencyGraphEdgeTooltip;
  x: number;
  y: number;
  below: boolean;
}>) {
  return (
    <div
      className={styles.dependencyGraphTooltip}
      data-below={below || undefined}
      role="tooltip"
      style={{ left: x, top: y }}
    >
      <p className={styles.dependencyGraphTooltip__title}>{tooltip.title}</p>
      <ul className={styles.dependencyGraphTooltip__lines}>
        {tooltip.lines.map((line) => <li key={line}>{line}</li>)}
      </ul>
    </div>
  );
}
