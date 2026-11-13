'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import {
  CircleSlash,
  IdCard,
  Layers,
  Lock,
  Network,
  Package,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { useId, useState } from 'react';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphComponentChoiceV1,
  LocalPreviewGraphViewModelV1,
} from '@daoyuan/previewer/view-model';

import { DependencyGraph } from './dependency-graph/DependencyGraph';
import type {
  LocalPreviewConflictNodeAction,
} from './conflict-action';
import disclosureStyles from './dependency-graph/dependency-graph-disclosure.module.css';
import { LocalPreviewDiagnosticOverlay } from './LocalPreviewDiagnosticOverlay';
import {
  localPreviewGraphComponentChoiceAccessibleText,
  localPreviewGraphEdgeAccessibleText,
  localPreviewGraphNodeAccessibleText,
  localPreviewGraphSummaryText,
  localPreviewGraphUnresolvedAccessibleText,
} from './graph-text';
import { localPreviewNodeLabelText } from './node-label-text';
import styles from './local-preview-visuals.module.css';

export type LocalPreviewGraphConflictAction = LocalPreviewConflictNodeAction;

export interface LocalPreviewGraphProps {
  graph: LocalPreviewGraphViewModelV1;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  className?: string;
  compact?: boolean;
  headerStats?: readonly LocalPreviewGraphHeaderStat[];
  /** Disable the graph's diagnostic card when an outer layout renders it separately. */
  renderOverlay?: boolean;
  onSelectedNodeIdChange?(nodeId: string | null): void;
  /** Node selected when the graph mounts, such as a selection the host restored. */
  initialSelectedNodeId?: string | null;
  onConflictAction?(action: LocalPreviewConflictNodeAction): Promise<boolean>;
  selectComponent?(componentId: string): Promise<boolean>;
}

/**
 * Each statistic carries the glyph for its meaning, so the row reads at a glance instead of as six equal text
 * pairs. This table is the single source of truth for the stat vocabulary: the identity union below is derived
 * from it, so adding a glyph adds an id and removing an id requires a glyph edit. The icon is chosen by that
 * stable id, never by the label, so every locale gets the same glyphs; the cell's accessible name still comes
 * from its label and value.
 */
export const HEADER_STAT_ICONS = {
  'character-card': IdCard,
  core: Layers,
  installed: Package,
  adjustments: SlidersHorizontal,
  locked: Lock,
  remove: CircleSlash,
} as const satisfies Record<string, LucideIcon>;

export type LocalPreviewGraphHeaderStatId = keyof typeof HEADER_STAT_ICONS;

export type LocalPreviewGraphHeaderStat = Readonly<{
  id: LocalPreviewGraphHeaderStatId;
  label: string;
  value: string;
  /** Identity cells and state counters; carried as data for callers and inspection. */
  emphasis?: 'identity' | 'count';
}>;

function componentChoiceGroups(t: ReturnType<typeof useTranslations<keyof typeof localPreviewGraphMessages.en>>) {
  return [
  {
    action: 'activate',
    title: t("inactive_components"),
    listLabel: t("inactive_component_list"),
    actionLabel: t("activate"),
    pendingLabel: t("activating"),
    unavailableLabel: t("cannot_activate_now"),
  },
  {
    action: 'switch-role-pool',
    title: t("other_options"),
    listLabel: t("other_options_list"),
    actionLabel: t("switch_to"),
    pendingLabel: t("switching_to"),
    unavailableLabel: t("cannot_switch_now"),
  },
] as const;
}


function LocalPreviewComponentChoices({
  components,
  selectComponent,
}: Readonly<{
  components: readonly LocalPreviewGraphComponentChoiceV1[];
  selectComponent?: LocalPreviewGraphProps['selectComponent'];
}>) {
  const t = useTranslations(localPreviewGraphMessages);
  const [pendingComponentId, setPendingComponentId] = useState<string | null>(null);
  if (components.length === 0) return null;
  const requestSelection = (componentId: string) => {
    if (!selectComponent || pendingComponentId !== null) return;
    setPendingComponentId(componentId);
    void selectComponent(componentId)
      .catch(() => false)
      .finally(() => {
        setPendingComponentId((current) => current === componentId ? null : current);
      });
  };
  return (
    <div className={styles.previewGraph__componentChoices}>
      {componentChoiceGroups(t).map((group) => {
        const choices = components.filter(({ action }) => action === group.action);
        if (choices.length === 0) return null;
        return (
          <details
            aria-label={group.title}
            className={disclosureStyles.disclosure}
            key={group.action}
          >
            <summary>
              <span>{group.title}</span>
              <Badge variant="outline">{choices.length}</Badge>
            </summary>
            <ul aria-label={group.listLabel} aria-live="polite">
              {choices.map((component) => {
                const title = localPreviewNodeLabelText(component.label, t);
                const pending = pendingComponentId === component.ownerId;
                const buttonLabel = pending ? group.pendingLabel : group.actionLabel;
                return (
                  <li key={component.nodeId}>
                    <span>
                      <span>{title}</span>
                      <small>v{component.version}</small>
                    </span>
                    {component.actionable ? (
                      <Button
                        aria-label={`${buttonLabel} ${title}`}
                        disabled={!selectComponent || pendingComponentId !== null}
                        onClick={() => requestSelection(component.ownerId)}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {buttonLabel}
                      </Button>
                    ) : (
                      <small>{group.unavailableLabel}</small>
                    )}
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
    </div>
  );
}

function LocalPreviewGraphLinearSummary({
  graph,
}: Pick<LocalPreviewGraphProps, 'graph'>) {
  const t = useTranslations(localPreviewGraphMessages);
  const labelByNodeId = new Map(graph.nodes.map(({ nodeId, label }) => [nodeId, label] as const));
  return (
    <section className={styles.previewGraph__linearSummary}>
      <h3>{t("dependency_summary")}</h3>
      <p>{localPreviewGraphSummaryText(graph.summary, t)}</p>
      <h4>{t("content")}</h4>
      <ol>
        {graph.nodes.map((node) => (
          <li key={node.nodeId}>{localPreviewGraphNodeAccessibleText(node, t)}</li>
        ))}
      </ol>
      <h4>{t("dependencies")}</h4>
      <ul>
        {graph.edges.map((edge) => (
          <li key={edge.edgeId}>
            {localPreviewGraphEdgeAccessibleText(
              edge,
              labelByNodeId.get(edge.sourceNodeId),
              labelByNodeId.get(edge.targetNodeId),
              t,
            )}
          </li>
        ))}
        {graph.unresolvedRelations.map((relation) => (
          <li key={relation.relationId}>
            {localPreviewGraphUnresolvedAccessibleText(
              relation,
              labelByNodeId.get(relation.declaredByNodeId),
              t,
            )}
          </li>
        ))}
      </ul>
      {componentChoiceGroups(t).map((group) => {
        const choices = graph.componentChoices.filter(({ action }) => (
          action === group.action
        ));
        return choices.length > 0 ? (
          <section key={group.action}>
            <h4>{group.title}</h4>
            <ul>
              {choices.map((component) => (
                <li key={component.nodeId}>
                  {localPreviewGraphComponentChoiceAccessibleText(component, t)}
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })}
    </section>
  );
}

export function LocalPreviewGraph({
  graph,
  overlay,
  className,
  compact = false,
  headerStats = [],
  selectComponent,
  onConflictAction,
  onSelectedNodeIdChange,
  initialSelectedNodeId,
  renderOverlay = true,
}: LocalPreviewGraphProps) {
  const t = useTranslations(localPreviewGraphMessages);
  const headingId = useId();
  const blockedNodes = graph.summary.blockedNodes;
  return (
    <section
      aria-labelledby={headingId}
      className={cn(styles.previewGraph, className)}
      data-compact={compact || undefined}
      data-state={overlay.state}
    >
      <div className={styles.previewGraph__head}>
        <div className={styles.previewGraph__titleRow}>
          <h2
            className={cn(styles.previewGraph__title, compact && 'sr-only')}
            id={headingId}
          >
            {t("dependencies")}
          </h2>
          <div aria-label={t("dependency_statistics")} className={styles.previewGraph__counts} role="group">
            <span>{graph.summary.nodeCount} {t("content_items")}</span>
            <span>{graph.summary.edgeCount} {t("dependencies_55")}</span>
            {blockedNodes > 0 ? (
              <span data-tone="danger">{blockedNodes} {t("items_requiring_action")}</span>
            ) : null}
          </div>
        </div>
        {headerStats.length > 0 ? (
          <div className={styles.previewGraph__ledger}>
            <dl className={styles.previewGraph__sessionStats} aria-label={t("local_preview_statistics")}>
              {headerStats.map((stat) => {
                const StatIcon = HEADER_STAT_ICONS[stat.id];
                return (
                  <div
                    data-empty={stat.value === '0' || undefined}
                    data-emphasis={stat.emphasis}
                    key={stat.id}
                  >
                    <dt>
                      <StatIcon aria-hidden="true" />
                      <span>{stat.label}</span>
                    </dt>
                    <dd title={stat.value}>{stat.value}</dd>
                  </div>
                );
              })}
            </dl>
          </div>
        ) : null}
      </div>

      {renderOverlay && !compact ? (
        <LocalPreviewDiagnosticOverlay graph={graph} overlay={overlay} />
      ) : null}

      <div className={styles.previewGraph__stage}>
        {renderOverlay && compact ? (
          <LocalPreviewDiagnosticOverlay
            graph={graph}
            overlay={overlay}
            variant="floating"
          />
        ) : null}
        {graph.nodes.length === 0 ? (
          <div className={styles.previewGraph__empty}>
            <Network aria-hidden="true" className={styles.previewGraph__emptyIcon} />
            <h3>{t("no_active_dependencies")}</h3>
            <p>{t("this_configuration_has_no_active_components_or_installed_extensions")}</p>
            <LocalPreviewComponentChoices
              components={graph.componentChoices}
              selectComponent={selectComponent}
            />
          </div>
        ) : (
          <DependencyGraph
            compact={compact}
            graph={graph}
            onConflictAction={onConflictAction}
            onSelectedNodeIdChange={onSelectedNodeIdChange}
            initialSelectedNodeId={initialSelectedNodeId}
            overlay={overlay}
          >
            <LocalPreviewComponentChoices
              components={graph.componentChoices}
              selectComponent={selectComponent}
            />
          </DependencyGraph>
        )}
      </div>

      <LocalPreviewGraphLinearSummary graph={graph} />
    </section>
  );
}
