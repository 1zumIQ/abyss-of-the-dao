'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { useId, useState } from 'react';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphUninstalledComponentV2,
  LocalPreviewGraphViewModelV2,
} from '@/modules/local-preview/ui/view-model';
import { WorkshopSectionHead } from '@/modules/shell/ui/WorkshopSectionHead';

import { DependencyGraph } from './dependency-graph/DependencyGraph';
import disclosureStyles from './dependency-graph/dependency-graph-disclosure.module.css';
import { LocalPreviewDiagnosticOverlay } from './LocalPreviewDiagnosticOverlay';
import styles from './local-preview-visuals.module.css';

export interface LocalPreviewGraphProps {
  graph: LocalPreviewGraphViewModelV2;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  className?: string;
  compact?: boolean;
  headerStats?: readonly LocalPreviewGraphHeaderStat[];
  /** 诊断卡改由外部布局渲染(如配置预览页右列)时关闭图卡内渲染。 */
  renderOverlay?: boolean;
  onSelectedNodeIdChange?(nodeId: string | null): void;
  installComponent?(componentId: string): Promise<boolean>;
}

export type LocalPreviewGraphHeaderStat = Readonly<{
  label: string;
  value: string;
}>;

function LocalPreviewUninstalledComponents({
  components,
  installComponent,
}: Readonly<{
  components: readonly LocalPreviewGraphUninstalledComponentV2[];
  installComponent?: LocalPreviewGraphProps['installComponent'];
}>) {
  const [installingComponentId, setInstallingComponentId] = useState<string | null>(null);
  if (components.length === 0) return null;
  const requestInstallation = (componentId: string) => {
    if (!installComponent || installingComponentId !== null) return;
    setInstallingComponentId(componentId);
    void installComponent(componentId)
      .catch(() => false)
      .finally(() => {
        setInstallingComponentId((current) => current === componentId ? null : current);
      });
  };
  return (
    <details
      aria-label="未安装组件"
      className={cn(
        disclosureStyles.disclosure,
        styles.previewGraph__uninstalledComponents,
      )}
    >
      <summary>
        <span>未安装组件</span>
        <Badge variant="outline">{components.length}</Badge>
      </summary>
      <ul aria-label="未安装组件列表">
        {components.map((component) => (
          <li key={component.nodeId}>
            <span>
              <span>{component.title}</span>
              <small>v{component.version}</small>
            </span>
            {component.installable ? (
              <Button
                aria-label={`${
                  installingComponentId === component.ownerId ? '正在安装' : '安装'
                } ${component.title}`}
                disabled={!installComponent || installingComponentId !== null}
                onClick={() => requestInstallation(component.ownerId)}
                size="sm"
                type="button"
                variant="outline"
              >
                {installingComponentId === component.ownerId ? '正在安装' : '安装'}
              </Button>
            ) : (
              <small>当前不可安装</small>
            )}
          </li>
        ))}
      </ul>
    </details>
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
      {graph.uninstalledComponents.length > 0 ? (
        <>
          <h4>未安装组件</h4>
          <ul>
            {graph.uninstalledComponents.map((component) => (
              <li key={component.nodeId}>{component.accessibleText}</li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

export function LocalPreviewGraph({
  graph,
  overlay,
  className,
  compact = false,
  headerStats = [],
  installComponent,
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
          <p>当前配置中没有已安装的依赖内容。</p>
          <LocalPreviewUninstalledComponents
            components={graph.uninstalledComponents}
            installComponent={installComponent}
          />
        </div>
      ) : (
        <DependencyGraph
          compact={compact}
          graph={graph}
          onSelectedNodeIdChange={onSelectedNodeIdChange}
          overlay={overlay}
        >
          <LocalPreviewUninstalledComponents
            components={graph.uninstalledComponents}
            installComponent={installComponent}
          />
        </DependencyGraph>
      )}

      <LocalPreviewGraphLinearSummary graph={graph} />
    </section>
  );
}
