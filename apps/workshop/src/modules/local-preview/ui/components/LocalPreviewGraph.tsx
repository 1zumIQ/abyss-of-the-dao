'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { LocateFixed } from 'lucide-react';
import {
  ControlButton,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  type AriaLabelConfig,
  type EdgeTypes,
  type NodeTypes,
  type OnEdgesChange,
  type OnNodesChange,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphUninstalledComponentV2,
  LocalPreviewGraphViewModelV2,
} from '@/modules/local-preview/ui/view-model';
import { WorkshopSectionHead } from '@/modules/shell/ui/WorkshopSectionHead';

import { LocalPreviewDiagnosticOverlay } from './LocalPreviewDiagnosticOverlay';
import { LocalPreviewGraphEdge } from './LocalPreviewGraphEdge';
import { LocalPreviewGraphNode } from './LocalPreviewGraphNode';
import {
  layoutLocalPreviewGraphV1,
  localPreviewGraphNodeSizeV1,
  type LocalPreviewFlowEdgeV1,
  type LocalPreviewFlowNodeV1,
} from './local-preview-graph-layout';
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

type FlowSelection = Readonly<{
  kind: 'node' | 'edge';
  id: string;
}> | null;

const nodeTypes = Object.freeze({
  'local-preview': LocalPreviewGraphNode,
}) satisfies NodeTypes;

const edgeTypes = Object.freeze({
  'local-preview': LocalPreviewGraphEdge,
}) satisfies EdgeTypes;

const fitViewOptions = Object.freeze({
  padding: 0.18,
  minZoom: 0.3,
  maxZoom: 1,
  duration: 0,
});

const ariaLabelConfig = Object.freeze({
  'node.a11yDescription.default': '按 Enter 或空格选择节点，使用 Tab 在节点之间移动焦点。',
  'node.a11yDescription.keyboardDisabled': '依赖图节点。',
  'node.a11yDescription.ariaLiveMessage': ({ direction }: { direction: string }) => (
    `已移动到${direction}方向的节点`
  ),
  'edge.a11yDescription.default': '按 Enter 选择关系。',
  'controls.ariaLabel': '依赖图视图控制',
  'controls.zoomIn.ariaLabel': '放大依赖图',
  'controls.zoomOut.ariaLabel': '缩小依赖图',
  'controls.fitView.ariaLabel': '显示完整依赖图',
  'controls.interactive.ariaLabel': '切换图交互',
  'minimap.ariaLabel': '依赖图缩略图',
  'handle.ariaLabel': '关系连接点',
}) satisfies Partial<AriaLabelConfig>;

function sameSelection(left: FlowSelection, right: FlowSelection): boolean {
  return left?.kind === right?.kind && left?.id === right?.id;
}

function validSelection(
  selection: FlowSelection,
  nodes: readonly LocalPreviewFlowNodeV1[],
  edges: readonly LocalPreviewFlowEdgeV1[],
): FlowSelection {
  if (selection?.kind === 'node' && nodes.some(({ id }) => id === selection.id)) {
    return selection;
  }
  if (selection?.kind === 'edge' && edges.some(({ id }) => id === selection.id)) {
    return selection;
  }
  return null;
}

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
      className={styles.previewGraph__uninstalledComponents}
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

function LocalPreviewGraphCanvas({
  graph,
  overlay,
  onSelectedNodeIdChange,
  installComponent,
}: Pick<
  LocalPreviewGraphProps,
  'graph' | 'overlay' | 'onSelectedNodeIdChange' | 'installComponent'
>) {
  const flowInstance = useRef<ReactFlowInstance<
    LocalPreviewFlowNodeV1,
    LocalPreviewFlowEdgeV1
  > | null>(null);
  const [selection, setSelection] = useState<FlowSelection>(null);
  const layout = useMemo(
    () => layoutLocalPreviewGraphV1(graph, overlay),
    [graph, overlay],
  );
  const currentSelection = validSelection(selection, layout.nodes, layout.edges);
  const nodes = useMemo(() => layout.nodes.map((node) => ({
    ...node,
    selected: currentSelection?.kind === 'node' && currentSelection.id === node.id,
  })), [currentSelection, layout.nodes]);
  const edges = useMemo(() => layout.edges.map((edge) => ({
    ...edge,
    selected: currentSelection?.kind === 'edge' && currentSelection.id === edge.id,
  })), [currentSelection, layout.edges]);

  const handleNodesChange: OnNodesChange<LocalPreviewFlowNodeV1> = useCallback((changes) => {
    const selected = [...changes].reverse().find((change) => (
      change.type === 'select' && change.selected
    ));
    if (selected?.type === 'select') {
      onSelectedNodeIdChange?.(selected.id);
    } else if (changes.some((change) => (
      change.type === 'select' && !change.selected
    ))) {
      onSelectedNodeIdChange?.(null);
    }
    setSelection((current) => {
      if (selected?.type === 'select') {
        const next = { kind: 'node' as const, id: selected.id };
        return sameSelection(current, next) ? current : next;
      }
      return current?.kind === 'node' && changes.some((change) => (
        change.type === 'select' && change.id === current.id && !change.selected
      ))
        ? null
        : current;
    });
  }, [onSelectedNodeIdChange]);

  const handleEdgesChange: OnEdgesChange<LocalPreviewFlowEdgeV1> = useCallback((changes) => {
    if (changes.some((change) => change.type === 'select' && change.selected)) {
      onSelectedNodeIdChange?.(null);
    }
    setSelection((current) => {
      const selected = [...changes].reverse().find((change) => (
        change.type === 'select' && change.selected
      ));
      if (selected?.type === 'select') {
        const next = { kind: 'edge' as const, id: selected.id };
        return sameSelection(current, next) ? current : next;
      }
      return current?.kind === 'edge' && changes.some((change) => (
        change.type === 'select' && change.id === current.id && !change.selected
      ))
        ? null
        : current;
    });
  }, [onSelectedNodeIdChange]);

  const handleInit = useCallback((instance: ReactFlowInstance<
    LocalPreviewFlowNodeV1,
    LocalPreviewFlowEdgeV1
  >) => {
    flowInstance.current = instance;
  }, []);

  const focusSelection = useCallback(() => {
    if (!currentSelection || !flowInstance.current) return;
    const focusNodes = currentSelection.kind === 'node'
      ? [{ id: currentSelection.id }]
      : layout.edges
          .filter(({ id }) => id === currentSelection.id)
          .flatMap(({ source, target }) => [{ id: source }, { id: target }]);
    if (focusNodes.length === 0) return;
    void flowInstance.current.fitView({
      nodes: focusNodes,
      padding: 0.8,
      minZoom: 0.55,
      maxZoom: 1.15,
      duration: 0,
    });
  }, [currentSelection, layout.edges]);

  // 画布高度随布局内容收缩:包围盒 × 1.36 作为紧凑目标(低于 fitView
  // padding 0.18 下的精确填满系数 1.5625,留出对称留白且避免过高的画布),
  // 上限与下限由 CSS clamp 控制。
  const canvasBlockSize = useMemo(() => {
    if (layout.nodes.length === 0) return null;
    let top = Infinity;
    let bottom = -Infinity;
    for (const node of layout.nodes) {
      const height = node.height ?? localPreviewGraphNodeSizeV1.height;
      top = Math.min(top, node.position.y);
      bottom = Math.max(bottom, node.position.y + height);
    }
    return Math.ceil((bottom - top) * 1.36);
  }, [layout.nodes]);

  const canvasStyle = canvasBlockSize === null
    ? undefined
    : ({ '--preview-graph-canvas-block': `${canvasBlockSize}px` } as CSSProperties);

  return (
    <>
      <div className={styles.previewGraph__canvas} style={canvasStyle}>
        {currentSelection ? null : (
          <p className={styles.previewGraph__hint}>选择一项查看详情。</p>
        )}
        <ReactFlow<LocalPreviewFlowNodeV1, LocalPreviewFlowEdgeV1>
          aria-label="本地配置依赖图"
          ariaLabelConfig={ariaLabelConfig}
          autoPanOnNodeFocus
          colorMode="dark"
          defaultMarkerColor="var(--text-faint)"
          deleteKeyCode={null}
          edges={edges}
          edgesFocusable
          edgesReconnectable={false}
          edgeTypes={edgeTypes}
          elementsSelectable
          fitView
          fitViewOptions={fitViewOptions}
          maxZoom={1.8}
          minZoom={0.25}
          multiSelectionKeyCode={null}
          nodes={nodes}
          nodesConnectable={false}
          nodesDraggable={false}
          nodesFocusable
          nodeTypes={nodeTypes}
          onEdgesChange={handleEdgesChange}
          onInit={handleInit}
          onNodesChange={handleNodesChange}
          panOnDrag
          panOnScroll={false}
          selectNodesOnDrag={false}
          selectionOnDrag={false}
          zoomOnDoubleClick={false}
          zoomOnPinch
          zoomOnScroll
        >
          <Controls
            aria-label="依赖图视图控制"
            orientation="horizontal"
            position="bottom-right"
            showInteractive={false}
          >
            <ControlButton
              aria-label="定位选中项"
              className={styles.previewGraph__locate}
              disabled={!currentSelection}
              onClick={focusSelection}
              title="定位选中项"
            >
              <LocateFixed className={styles.previewGraph__locateIcon} size={16} />
            </ControlButton>
          </Controls>
        </ReactFlow>
        <LocalPreviewUninstalledComponents
          components={graph.uninstalledComponents}
          installComponent={installComponent}
        />
      </div>
    </>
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
      <h4>关系</h4>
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
            <Badge variant="outline">{graph.summary.edgeCount} 条关系</Badge>
            {graph.summary.blockedNodes > 0 ? (
              <Badge variant="destructive">{graph.summary.blockedNodes} 项待处理</Badge>
            ) : null}
          </>
        }
        actionsLabel="依赖图统计"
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
        <ReactFlowProvider>
          <LocalPreviewGraphCanvas
            graph={graph}
            installComponent={installComponent}
            onSelectedNodeIdChange={onSelectedNodeIdChange}
            overlay={overlay}
          />
        </ReactFlowProvider>
      )}

      <LocalPreviewGraphLinearSummary graph={graph} />
    </section>
  );
}
