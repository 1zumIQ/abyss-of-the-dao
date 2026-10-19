import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewGraphMessages } from '@/modules/local-preview/ui/components/graph-messages';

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

/** Persistent legend for line and color semantics; replaces permanent edge labels. */
export function DependencyGraphLegend({
  defaultOpen,
  disclosureName,
}: Readonly<{ defaultOpen: boolean; disclosureName: string }>) {
  const t = useTranslations(localPreviewGraphMessages);
  return (
    <div className={styles.dependencyGraphLegendShell}>
      <details
        className={cn(disclosureStyles.disclosure, styles.dependencyGraphLegend)}
        name={disclosureName}
        open={defaultOpen}
      >
        <summary>{t("legend")}</summary>
        <ul>
          <li>
            <LegendSample />
            <span>{t("dependency")}</span>
          </li>
          <li>
            <LegendSample dashed tone="var(--error)" />
            <span>{t("conflict")}</span>
          </li>
          <li>
            <LegendSample marker tone="var(--warning)" />
            <span>{t("warning")}</span>
          </li>
          <li>
            <LegendSample tone="var(--gold-bright)" width={2.5} />
            <span>{t("needs_attention")}</span>
          </li>
        </ul>
      </details>
      <span className={styles.dependencyGraphLegend__help}>
        <WorkshopHelpHint label={t("dependency_legend")} size="compact">
          {t("hover_or_select_to_focus_related_content_and_dependencies")}</WorkshopHelpHint>
      </span>
    </div>
  );
}
