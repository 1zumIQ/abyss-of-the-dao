import { cn } from '@daoyuan/ui/cn';

import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

import disclosureStyles from './dependency-graph-disclosure.module.css';
import styles from './dependency-graph.module.css';

function LegendSample({
  dashed = false,
  marker = false,
  tone,
  width = 1.5,
}: Readonly<{
  dashed?: boolean;
  marker?: boolean;
  tone?: string;
  width?: number;
}>) {
  const stroke = tone ?? 'var(--text-faint)';
  return (
    <svg
      aria-hidden
      className={styles.dependencyGraphLegend__sample}
      height={10}
      width={28}
    >
      <line
        stroke={stroke}
        strokeDasharray={dashed ? '5 3' : undefined}
        strokeWidth={width}
        x1={1}
        x2={27}
        y1={5}
        y2={5}
      />
      {marker ? <circle cx={14} cy={5} fill={stroke} r={3} /> : null}
    </svg>
  );
}

/** 线型与颜色语义的常驻说明,替代被移除的边文字标签。 */
export function DependencyGraphLegend({
  defaultOpen,
}: Readonly<{ defaultOpen: boolean }>) {
  return (
    <div className={styles.dependencyGraphLegendShell}>
      <details
        className={cn(disclosureStyles.disclosure, styles.dependencyGraphLegend)}
        open={defaultOpen}
      >
        <summary>图例</summary>
        <ul>
          <li>
            <LegendSample />
            <span>依赖</span>
          </li>
          <li>
            <LegendSample dashed tone="var(--error)" />
            <span>冲突</span>
          </li>
          <li>
            <LegendSample marker tone="var(--warning)" />
            <span>警告</span>
          </li>
          <li>
            <LegendSample tone="var(--gold-bright)" width={2.5} />
            <span>需要留意</span>
          </li>
        </ul>
      </details>
      <span className={styles.dependencyGraphLegend__help}>
        <WorkshopHelpHint label="依赖关系图例" size="compact">
          悬停或选中可聚焦相关内容与依赖关系
        </WorkshopHelpHint>
      </span>
    </div>
  );
}
