'use client';

import { Badge } from '@daoyuan/ui/badge';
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
} from 'react';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphViewModelV1,
} from '@/modules/local-preview/ui/view-model';

import { LocalPreviewDiagnosticOverlay } from './LocalPreviewDiagnosticOverlay';
import { LocalPreviewGraphEdge } from './LocalPreviewGraphEdge';
import { LocalPreviewGraphNode } from './LocalPreviewGraphNode';
import {
  layoutLocalPreviewGraphV1,
  type LocalPreviewFlowEdgeV1,
  type LocalPreviewFlowNodeV1,
} from './local-preview-graph-layout';
import styles from './local-preview-visuals.module.css';

export interface LocalPreviewGraphProps {
  graph: LocalPreviewGraphViewModelV1;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  className?: string;
  compact?: boolean;
  headerStats?: readonly LocalPreviewGraphHeaderStat[];
  onSelectedNodeIdChange?(nodeId: string | null): void;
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

function LocalPreviewGraphCanvas({
  graph,
  overlay,
  onSelectedNodeIdChange,
}: Pick<
  LocalPreviewGraphProps,
  'graph' | 'overlay' | 'onSelectedNodeIdChange'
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

  return (
    <>
      <div className={styles.previewGraph__toolbar}>
        <p>选择一项查看详情。</p>
      </div>
      <div className={styles.previewGraph__canvas}>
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
    </section>
  );
}

export function LocalPreviewGraph({
  graph,
  overlay,
  className,
  compact = false,
  headerStats = [],
  onSelectedNodeIdChange,
}: LocalPreviewGraphProps) {
  const headingId = useId();
  return (
    <section
      aria-labelledby={headingId}
      className={cn(styles.previewGraph, className)}
      data-compact={compact || undefined}
      data-state={overlay.state}
    >
      <div className={styles.previewGraph__head}>
        <div className={styles.previewGraph__titleBlock}>
          <h2 id={headingId}>依赖关系</h2>
          {headerStats.length > 0 ? (
            <dl className={styles.previewGraph__sessionStats} aria-label="本地预览统计">
              {headerStats.map((stat) => (
                <div key={stat.label}>
                  <dt>{stat.label}</dt>
                  <dd>{stat.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </div>
        <div className={styles.previewGraph__counts} aria-label="依赖图统计">
          <Badge variant="outline">{graph.summary.nodeCount} 项内容</Badge>
          <Badge variant="outline">{graph.summary.edgeCount} 条关系</Badge>
          {graph.summary.blockedNodes > 0 ? (
            <Badge variant="destructive">{graph.summary.blockedNodes} 项待处理</Badge>
          ) : null}
        </div>
      </div>

      <LocalPreviewDiagnosticOverlay nodes={graph.nodes} overlay={overlay} />

      {graph.nodes.length === 0 ? (
        <div className={styles.previewGraph__empty}>
          <h3>暂无内容</h3>
          <p>选择角色卡或加入扩展后，这里会显示它们之间的关系。</p>
        </div>
      ) : (
        <ReactFlowProvider>
          <LocalPreviewGraphCanvas
            graph={graph}
            onSelectedNodeIdChange={onSelectedNodeIdChange}
            overlay={overlay}
          />
        </ReactFlowProvider>
      )}

      <LocalPreviewGraphLinearSummary graph={graph} />
    </section>
  );
}
