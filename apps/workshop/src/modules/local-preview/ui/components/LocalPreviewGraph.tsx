'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { useId, useState } from 'react';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphComponentChoiceV1,
  LocalPreviewGraphViewModelV1,
} from '@/modules/local-preview/ui/view-model';
import { WorkshopSectionHead } from '@/modules/shell/ui/WorkshopSectionHead';

import { DependencyGraph } from './dependency-graph/DependencyGraph';
import type {
  LocalPreviewConflictNodeAction,
} from './local-preview-conflict-action';
import disclosureStyles from './dependency-graph/dependency-graph-disclosure.module.css';
import { LocalPreviewDiagnosticOverlay } from './LocalPreviewDiagnosticOverlay';
import styles from './local-preview-visuals.module.css';

export type LocalPreviewGraphConflictAction = LocalPreviewConflictNodeAction;

export interface LocalPreviewGraphProps {
  graph: LocalPreviewGraphViewModelV1;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  className?: string;
  compact?: boolean;
  headerStats?: readonly LocalPreviewGraphHeaderStat[];
  /** 诊断卡改由外部布局渲染(如配置预览页右列)时关闭图卡内渲染。 */
  renderOverlay?: boolean;
  onSelectedNodeIdChange?(nodeId: string | null): void;
  onConflictAction?(action: LocalPreviewConflictNodeAction): Promise<boolean>;
  selectComponent?(componentId: string): Promise<boolean>;
}

export type LocalPreviewGraphHeaderStat = Readonly<{
  label: string;
  value: string;
}>;

const componentChoiceGroups = [
  {
    action: 'activate',
    title: '未激活组件',
    listLabel: '未激活组件列表',
    actionLabel: '激活',
    pendingLabel: '正在激活',
    unavailableLabel: '当前无法激活',
  },
  {
    action: 'switch-role-pool',
    title: '其他角色池方案',
    listLabel: '其他角色池方案列表',
    actionLabel: '切换到',
    pendingLabel: '正在切换到',
    unavailableLabel: '当前无法切换',
  },
] as const;

function LocalPreviewComponentChoices({
  components,
  selectComponent,
}: Readonly<{
  components: readonly LocalPreviewGraphComponentChoiceV1[];
  selectComponent?: LocalPreviewGraphProps['selectComponent'];
}>) {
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
      {componentChoiceGroups.map((group) => {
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
                const pending = pendingComponentId === component.ownerId;
                const buttonLabel = pending ? group.pendingLabel : group.actionLabel;
                return (
                  <li key={component.nodeId}>
                    <span>
                      <span>{component.title}</span>
                      <small>v{component.version}</small>
                    </span>
                    {component.actionable ? (
                      <Button
                        aria-label={`${buttonLabel} ${component.title}`}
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
  return (
    <section className={styles.previewGraph__linearSummary}>
      <h3>依赖关系摘要</h3>
      <p>{graph.summary.accessibleText}</p>
      <h4>内容</h4>
      <ol>
        {graph.nodes.map((node) => <li key={node.nodeId}>{node.accessibleText}</li>)}
      </ol>
      <h4>依赖关系</h4>
      <ul>
        {graph.edges.map((edge) => <li key={edge.edgeId}>{edge.accessibleText}</li>)}
        {graph.unresolvedRelations.map((relation) => (
          <li key={relation.relationId}>{relation.accessibleText}</li>
        ))}
      </ul>
      {componentChoiceGroups.map((group) => {
        const choices = graph.componentChoices.filter(({ action }) => (
          action === group.action
        ));
        return choices.length > 0 ? (
          <section key={group.action}>
            <h4>{group.title}</h4>
            <ul>
              {choices.map((component) => (
                <li key={component.nodeId}>{component.accessibleText}</li>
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
  renderOverlay = true,
}: LocalPreviewGraphProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className={cn(styles.previewGraph, className)}
      data-compact={compact || undefined}
      data-state={overlay.state}
    >
      <WorkshopSectionHead
        actions={
          <>
            <Badge variant="outline">{graph.summary.nodeCount} 项内容</Badge>
            <Badge variant="outline">{graph.summary.edgeCount} 条依赖关系</Badge>
            {graph.summary.blockedNodes > 0 ? (
              <Badge variant="destructive">{graph.summary.blockedNodes} 项待处理</Badge>
            ) : null}
          </>
        }
        actionsLabel="依赖关系统计"
        headingId={headingId}
        meta={headerStats.length > 0 ? (
          <dl className={styles.previewGraph__sessionStats} aria-label="本地预览统计">
            {headerStats.map((stat) => (
              <div key={stat.label}>
                <dt>{stat.label}</dt>
                <dd>{stat.value}</dd>
              </div>
            ))}
          </dl>
        ) : undefined}
        title="依赖关系"
      />

      {renderOverlay ? (
        <LocalPreviewDiagnosticOverlay nodes={graph.nodes} overlay={overlay} />
      ) : null}

      {graph.nodes.length === 0 ? (
        <div className={styles.previewGraph__empty}>
          <h3>暂无有效依赖</h3>
          <p>当前配置中没有已激活的组件或已安装的扩展。</p>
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
          overlay={overlay}
        >
          <LocalPreviewComponentChoices
            components={graph.componentChoices}
            selectComponent={selectComponent}
          />
        </DependencyGraph>
      )}

      <LocalPreviewGraphLinearSummary graph={graph} />
    </section>
  );
}
