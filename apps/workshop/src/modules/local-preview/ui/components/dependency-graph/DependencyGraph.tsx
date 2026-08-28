'use client';

import {
  ControlButton,
  Controls,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useReactFlow,
  useStore,
  type AriaLabelConfig,
  type EdgeTypes,
  type NodeTypes,
  type OnEdgesChange,
  type OnNodesChange,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { LocateFixed } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphViewModelV1,
} from '@/modules/local-preview/ui/view-model';

import {
  localPreviewConflictNodeAction,
  localPreviewConflictNodeActionLabel,
  type LocalPreviewConflictNodeAction,
} from '../local-preview-conflict-action';
import {
  focusNeighborhood,
  overlayHighlightReferences,
  type DependencyGraphFocus,
} from './dependency-graph-focus';
import {
  dependencyGraphNodeSize,
  type DependencyGraphFlowEdge,
  type DependencyGraphFlowNode,
  type DependencyGraphLayout,
} from './dependency-graph-layout';
import { DependencyGraphEdge } from './DependencyGraphEdge';
import { DependencyGraphLegend } from './DependencyGraphLegend';
import { DependencyGraphNode } from './DependencyGraphNode';
import {
  dependencyGraphEdgeTooltip,
  DependencyGraphTooltip,
} from './DependencyGraphTooltip';
import styles from './dependency-graph.module.css';
import { useDependencyGraphLayout } from './useDependencyGraphLayout';

export interface DependencyGraphProps {
  graph: LocalPreviewGraphViewModelV1;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  compact?: boolean;
  onSelectedNodeIdChange?(nodeId: string | null): void;
  onConflictAction?(action: LocalPreviewConflictNodeAction): Promise<boolean>;
  /** 画布叠层追加内容(组件选择折叠区)。 */
  children?: ReactNode;
}

const nodeTypes = Object.freeze({
  'dependency-graph': DependencyGraphNode,
}) satisfies NodeTypes;

const edgeTypes = Object.freeze({
  'dependency-graph': DependencyGraphEdge,
}) satisfies EdgeTypes;

const fitViewOptions = Object.freeze({
  padding: 0.14,
  minZoom: 0.3,
  maxZoom: 1,
  duration: 0,
});

const reactFlowProOptions = Object.freeze({
  hideAttribution: true,
});

const ariaLabelConfig = Object.freeze({
  'node.a11yDescription.default': '按 Enter 或空格选择内容，使用 Tab 在内容之间移动焦点。',
  'node.a11yDescription.keyboardDisabled': '依赖内容。',
  'node.a11yDescription.ariaLiveMessage': ({ direction }: { direction: string }) => (
    `已移动到${direction}方向的内容`
  ),
  'edge.a11yDescription.default': '按 Enter 选择依赖关系。',
  'controls.ariaLabel': '依赖关系视图控制',
  'controls.zoomIn.ariaLabel': '放大依赖关系视图',
  'controls.zoomOut.ariaLabel': '缩小依赖关系视图',
  'controls.fitView.ariaLabel': '显示完整依赖关系',
  'controls.interactive.ariaLabel': '开启或关闭关系图操作',
  'minimap.ariaLabel': '依赖关系缩略图',
  'handle.ariaLabel': '依赖内容连接位置',
}) satisfies Partial<AriaLabelConfig>;

type TooltipState = Readonly<{
  edgeId: string;
  x: number;
  y: number;
  below: boolean;
}>;

function sameFocus(left: DependencyGraphFocus | null, right: DependencyGraphFocus | null): boolean {
  return left?.kind === right?.kind && left?.id === right?.id;
}

function validFocus(
  focus: DependencyGraphFocus | null,
  layout: DependencyGraphLayout,
): DependencyGraphFocus | null {
  if (focus?.kind === 'node' && layout.nodes.some(({ id }) => id === focus.id)) {
    return focus;
  }
  if (focus?.kind === 'edge' && layout.edges.some(({ id }) => id === focus.id)) {
    return focus;
  }
  return null;
}

function DependencyGraphFlow({
  graph,
  layout,
  overlay,
  compact,
  onConflictAction,
  onSelectedNodeIdChange,
}: Readonly<{
  graph: LocalPreviewGraphViewModelV1;
  layout: DependencyGraphLayout;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  compact: boolean;
  onConflictAction?: DependencyGraphProps['onConflictAction'];
  onSelectedNodeIdChange?: DependencyGraphProps['onSelectedNodeIdChange'];
}>) {
  const { fitView, viewportInitialized } = useReactFlow<
    DependencyGraphFlowNode,
    DependencyGraphFlowEdge
  >();
  const nodesInitialized = useNodesInitialized();
  const viewportMeasured = useStore((state) => state.width > 0 && state.height > 0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [selection, setSelection] = useState<DependencyGraphFocus | null>(null);
  const [hovered, setHovered] = useState<DependencyGraphFocus | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const [pendingConflictNodeId, setPendingConflictNodeId] = useState<string | null>(null);
  const pendingConflictNodeIdRef = useRef<string | null>(null);

  const requestConflictAction = useCallback((
    nodeId: string,
    action: LocalPreviewConflictNodeAction,
  ) => {
    if (!onConflictAction || pendingConflictNodeIdRef.current !== null) return;
    pendingConflictNodeIdRef.current = nodeId;
    setPendingConflictNodeId(nodeId);
    void Promise.resolve()
      .then(() => onConflictAction(action))
      .catch(() => false)
      .finally(() => {
        if (pendingConflictNodeIdRef.current !== nodeId) return;
        pendingConflictNodeIdRef.current = null;
        setPendingConflictNodeId(null);
      });
  }, [onConflictAction]);

  // 诊断高亮是同步映射,不触发布局重算;布局因 graph 变化异步到达时,
  // 旧帧继续渲染,选择与视口都不会丢失。
  const highlighted = useMemo(
    () => overlayHighlightReferences(graph, overlay),
    [graph, overlay],
  );
  const highlightedLayout = useMemo<DependencyGraphLayout>(() => ({
    nodes: layout.nodes.map((node) => ({
      ...node,
      data: { ...node.data, highlighted: highlighted.nodeIds.has(node.id) },
    })),
    edges: layout.edges.map((edge) => ({
      ...edge,
      data: { ...edge.data, highlighted: highlighted.edgeIds.has(edge.id) },
    })),
  }), [highlighted, layout]);

  const currentSelection = validFocus(selection, highlightedLayout);
  const activeFocus = hovered ?? currentSelection;
  const neighborhood = useMemo(
    () => (activeFocus ? focusNeighborhood(activeFocus, highlightedLayout.edges) : null),
    [activeFocus, highlightedLayout.edges],
  );

  const nodes = useMemo(() => highlightedLayout.nodes.map((node) => {
    const conflictAction = onConflictAction
      ? localPreviewConflictNodeAction(node.data.viewModel)
      : null;
    return {
      ...node,
      selected: currentSelection?.kind === 'node' && currentSelection.id === node.id,
      data: {
        ...node.data,
        dimmed: neighborhood !== null && !neighborhood.nodeIds.has(node.id),
        conflictAction: conflictAction === null ? null : {
          disabled: pendingConflictNodeId !== null,
          label: localPreviewConflictNodeActionLabel(
            conflictAction,
            node.data.viewModel.title,
          ),
          pending: pendingConflictNodeId === node.id,
          run: () => requestConflictAction(node.id, conflictAction),
        },
      },
    };
  }), [
    currentSelection,
    highlightedLayout.nodes,
    neighborhood,
    onConflictAction,
    pendingConflictNodeId,
    requestConflictAction,
  ]);
  const edges = useMemo(() => highlightedLayout.edges.map((edge) => ({
    ...edge,
    selected: currentSelection?.kind === 'edge' && currentSelection.id === edge.id,
    data: {
      ...edge.data,
      dimmed: neighborhood !== null && !neighborhood.edgeIds.has(edge.id),
    },
  })), [currentSelection, highlightedLayout.edges, neighborhood]);

  // 静态节点会同步提供完整几何;容器与 pan/zoom 挂载完成后,首次和真实
  // 结构变化共用一条下一帧取景路径。高亮、悬停与选择不重置用户视口。
  const structureSignature = useMemo(() => (
    `${layout.nodes.map(({ id }) => id).join(' ')}|${layout.edges.map(({ id }) => id).join(' ')}`
  ), [layout]);
  const viewportReady = viewportInitialized && viewportMeasured;
  const fittedStructureSignature = useRef<string | null>(null);
  useEffect(() => {
    if (
      !nodesInitialized
      || !viewportReady
      || fittedStructureSignature.current === structureSignature
    ) return;
    const frame = window.requestAnimationFrame(() => {
      fittedStructureSignature.current = structureSignature;
      void fitView(fitViewOptions);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fitView, nodesInitialized, structureSignature, viewportReady]);

  const handleNodesChange: OnNodesChange<DependencyGraphFlowNode> = useCallback((changes) => {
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
        return sameFocus(current, next) ? current : next;
      }
      return current?.kind === 'node' && changes.some((change) => (
        change.type === 'select' && change.id === current.id && !change.selected
      ))
        ? null
        : current;
    });
  }, [onSelectedNodeIdChange]);

  const selectEdge = useCallback((edgeId: string) => {
    onSelectedNodeIdChange?.(null);
    setSelection((current) => {
      const next = { kind: 'edge' as const, id: edgeId };
      return sameFocus(current, next) ? current : next;
    });
  }, [onSelectedNodeIdChange]);

  const handleEdgesChange: OnEdgesChange<DependencyGraphFlowEdge> = useCallback((changes) => {
    const selected = [...changes].reverse().find((change) => (
      change.type === 'select' && change.selected
    ));
    if (selected?.type === 'select') {
      selectEdge(selected.id);
      return;
    }
    setSelection((current) => (
      current?.kind === 'edge' && changes.some((change) => (
        change.type === 'select' && change.id === current.id && !change.selected
      ))
        ? null
        : current
    ));
  }, [selectEdge]);

  const tooltipPosition = useCallback((event: MouseEvent, edgeId: string): TooltipState => {
    const bounds = containerRef.current?.getBoundingClientRect();
    const x = event.clientX - (bounds?.left ?? 0);
    const y = event.clientY - (bounds?.top ?? 0);
    return { edgeId, x, y, below: y < 72 };
  }, []);

  const handleEdgeEnter = useCallback((event: MouseEvent, edge: DependencyGraphFlowEdge) => {
    setHovered({ kind: 'edge', id: edge.id });
    setTooltip(tooltipPosition(event, edge.id));
  }, [tooltipPosition]);

  const handleEdgeMove = useCallback((event: MouseEvent, edge: DependencyGraphFlowEdge) => {
    setTooltip((current) => (current?.edgeId === edge.id
      ? tooltipPosition(event, edge.id)
      : current));
  }, [tooltipPosition]);

  const clearHover = useCallback(() => {
    setHovered(null);
    setTooltip(null);
  }, []);

  const handleNodeEnter = useCallback((_: MouseEvent, node: DependencyGraphFlowNode) => {
    setHovered({ kind: 'node', id: node.id });
  }, []);

  const handleEdgeClick = useCallback((event: MouseEvent, edge: DependencyGraphFlowEdge) => {
    // 选择状态由 onEdgesChange 承载;点击只补充触屏友好的详情浮层。
    setTooltip(tooltipPosition(event, edge.id));
  }, [tooltipPosition]);

  const clearSelection = useCallback(() => {
    setSelection(null);
    setTooltip(null);
    onSelectedNodeIdChange?.(null);
  }, [onSelectedNodeIdChange]);

  const handleKeyDown = useCallback((event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') clearSelection();
  }, [clearSelection]);

  const handlePaneClick = clearSelection;

  const focusSelection = useCallback(() => {
    if (!currentSelection) return;
    const focusNodes = currentSelection.kind === 'node'
      ? [{ id: currentSelection.id }]
      : layout.edges
          .filter(({ id }) => id === currentSelection.id)
          .flatMap(({ source, target }) => [{ id: source }, { id: target }]);
    if (focusNodes.length === 0) return;
    void fitView({
      nodes: focusNodes,
      padding: 0.8,
      minZoom: 0.55,
      maxZoom: 1.15,
      duration: 0,
    });
  }, [currentSelection, fitView, layout.edges]);

  const tooltipEdge = tooltip
    ? layout.edges.find(({ id }) => id === tooltip.edgeId) ?? null
    : null;

  return (
    <div
      className={styles.dependencyGraph__viewport}
      onKeyDown={handleKeyDown}
      onMouseLeave={clearHover}
      ref={containerRef}
    >
      {currentSelection ? null : (
        <p className={styles.dependencyGraph__hint}>选择内容或依赖关系查看详情。</p>
      )}
      <ReactFlow<DependencyGraphFlowNode, DependencyGraphFlowEdge>
        aria-label="本地配置内容与依赖关系"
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
        maxZoom={1.8}
        minZoom={0.2}
        multiSelectionKeyCode={null}
        nodes={nodes}
        nodesConnectable={false}
        nodesDraggable={false}
        nodesFocusable
        nodeTypes={nodeTypes}
        onEdgeClick={handleEdgeClick}
        onEdgeMouseEnter={handleEdgeEnter}
        onEdgeMouseLeave={clearHover}
        onEdgeMouseMove={handleEdgeMove}
        onEdgesChange={handleEdgesChange}
        onNodeMouseEnter={handleNodeEnter}
        onNodeMouseLeave={clearHover}
        onNodesChange={handleNodesChange}
        onPaneClick={handlePaneClick}
        panOnDrag
        panOnScroll={false}
        proOptions={reactFlowProOptions}
        selectNodesOnDrag={false}
        selectionOnDrag={false}
        zoomOnDoubleClick={false}
        zoomOnPinch
        zoomOnScroll
      >
        <Panel position="top-left">
          <DependencyGraphLegend defaultOpen={!compact} />
        </Panel>
        <Controls
          aria-label="依赖关系视图控制"
          fitViewOptions={fitViewOptions}
          orientation="horizontal"
          position="bottom-right"
          showInteractive={false}
        >
          <ControlButton
            aria-label="定位选中内容或依赖关系"
            className={styles.dependencyGraph__locate}
            disabled={!currentSelection}
            onClick={focusSelection}
            title="定位选中内容或依赖关系"
          >
            <LocateFixed className={styles.dependencyGraph__locateIcon} size={16} />
          </ControlButton>
        </Controls>
        <MiniMap
          aria-label="依赖关系缩略图"
          className={styles.dependencyGraph__minimap}
          nodeColor={(node: DependencyGraphFlowNode) => (
            node.data.attention === 'none' ? 'var(--text-faint)' : 'var(--error)'
          )}
          nodeStrokeColor="var(--line-strong)"
          pannable
          position="bottom-left"
          zoomable
        />
      </ReactFlow>
      {tooltip && tooltipEdge ? (
        <DependencyGraphTooltip
          below={tooltip.below}
          tooltip={dependencyGraphEdgeTooltip(tooltipEdge.data)}
          x={tooltip.x}
          y={tooltip.y}
        />
      ) : null}
    </div>
  );
}

export function DependencyGraph({
  graph,
  overlay,
  compact = false,
  onConflictAction,
  onSelectedNodeIdChange,
  children,
}: DependencyGraphProps) {
  const layout = useDependencyGraphLayout(graph);

  // 画布高度随布局内容收缩:包围盒 × 1.36 作为紧凑目标,上下限由 CSS clamp 控制。
  const canvasBlockSize = useMemo(() => {
    if (!layout || layout.nodes.length === 0) return null;
    let top = Infinity;
    let bottom = -Infinity;
    for (const node of layout.nodes) {
      const height = node.height ?? dependencyGraphNodeSize.height;
      top = Math.min(top, node.position.y);
      bottom = Math.max(bottom, node.position.y + height);
    }
    return Math.ceil((bottom - top) * 1.36);
  }, [layout]);

  const canvasStyle = canvasBlockSize === null
    ? undefined
    : ({ '--dependency-graph-canvas-block': `${canvasBlockSize}px` } as CSSProperties);

  return (
    <div
      className={styles.dependencyGraph__canvas}
      data-compact={compact || undefined}
      style={canvasStyle}
    >
      {layout ? (
        <ReactFlowProvider>
          <DependencyGraphFlow
            compact={compact}
            graph={graph}
            layout={layout}
            onConflictAction={onConflictAction}
            onSelectedNodeIdChange={onSelectedNodeIdChange}
            overlay={overlay}
          />
        </ReactFlowProvider>
      ) : (
        <p className={styles.dependencyGraph__loading} role="status">
          正在整理依赖关系…
        </p>
      )}
      {children}
    </div>
  );
}
