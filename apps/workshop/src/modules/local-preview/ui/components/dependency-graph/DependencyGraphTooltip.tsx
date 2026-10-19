import { DEFAULT_LOCALE, translate, type MessageParameters } from '@daoyuan/i18n/core';
import { localPreviewGraphMessages } from '@/modules/local-preview/ui/components/graph-messages';

import { localPreviewGraphEdgeStatusText } from '../graph-text';
import { localPreviewNodeLabelText } from '../node-label-text';
import type { DependencyGraphFlowEdge } from './dependency-graph-layout';
import styles from './dependency-graph.module.css';

type MessageTranslator = (key: keyof typeof localPreviewGraphMessages.en, params?: MessageParameters) => string;
const englishTranslation: MessageTranslator = (key, params) => translate(localPreviewGraphMessages, DEFAULT_LOCALE, key, params);

export type DependencyGraphEdgeTooltip = Readonly<{
  title: string;
  lines: readonly string[];
}>;

const satisfactionLabels = Object.freeze({
  satisfied: "satisfied",
  unsatisfied: "version_range_not_satisfied",
  conflicting: "conflicting",
  unverified: "not_verified_yet",
} as const);

const changeLabels = Object.freeze({
  added: "added_relation",
  removed: "removed",
  changed: "declaration_changed",
} as const);

/** On-demand edge details for hover or selection, replacing permanent edge labels. */
export function dependencyGraphEdgeTooltip(
  data: DependencyGraphFlowEdge['data'], t: MessageTranslator = englishTranslation
): DependencyGraphEdgeTooltip {
  const { viewModel, sourceLabel, targetLabel } = data!;
  const sourceTitle = sourceLabel ? localPreviewNodeLabelText(sourceLabel, t) : t("graph.accessible.unrecognizedSource");
  const targetTitle = targetLabel ? localPreviewNodeLabelText(targetLabel, t) : t("graph.accessible.unrecognizedTarget");
  const lines: string[] = [];
  const range = viewModel.declarations.proposed[0]?.range
    ?? viewModel.declarations.actual[0]?.range
    ?? null;
  lines.push(range
    ? `${viewModel.kind === 'conflict' ? t("conflict") : t("dependency")} ${range}`
    : (viewModel.kind === 'conflict' ? t("conflict") : t("dependency")));
  const satisfaction = viewModel.satisfaction.proposed;
  if (satisfaction !== 'absent' && viewModel.attention === 'none') {
    lines.push(t(satisfactionLabels[satisfaction]));
  }
  if (viewModel.attention !== 'none' && viewModel.statusLabels.length > 0) {
    lines.push(localPreviewGraphEdgeStatusText(viewModel, t));
  }
  if (viewModel.change !== 'preserved') {
    lines.push(t(changeLabels[viewModel.change]));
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
