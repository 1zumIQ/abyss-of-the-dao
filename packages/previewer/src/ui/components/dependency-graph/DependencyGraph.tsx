'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';

import {
  getViewportForBounds,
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
import { LocateFixed, Map, Maximize, Minus, Plus } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphViewModelV1,
} from '@daoyuan/previewer/view-model';

import {
  localPreviewConflictNodeAction,
  localPreviewConflictNodeActionLabel,
  type LocalPreviewConflictNodeAction,
} from '../conflict-action';
import {
  localPreviewGraphEdgeAccessibleText,
  localPreviewGraphNodeAccessibleText,
} from '../graph-text';
import { localPreviewNodeLabelText } from '../node-label-text';
import {
  focusNeighborhood,
  overlayHighlightReferences,
  type DependencyGraphFocus,
} from './dependency-graph-focus';
import {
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

interface DependencyGraphProps {
  graph: LocalPreviewGraphViewModelV1;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  compact?: boolean;
  onSelectedNodeIdChange?(nodeId: string | null): void;
  /** Node selected when the graph mounts, such as a selection the host restored. */
  initialSelectedNodeId?: string | null;
  onConflictAction?(action: LocalPreviewConflictNodeAction): Promise<boolean>;
  /** Additional canvas overlay content, including component choices. */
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
});

const fitSelectionOptions = Object.freeze({
  padding: 0.8,
  minZoom: 0.55,
  maxZoom: 1.15,
});

type DependencyGraphFitTarget = 'all' | readonly string[];

const reactFlowProOptions = Object.freeze({
  hideAttribution: true,
});

function createAriaLabelConfig(t: ReturnType<typeof useTranslations<keyof typeof localPreviewGraphMessages.en>>) {
  return Object.freeze({
  'node.a11yDescription.default': t("press_enter_or_space_to_select_content_use_tab_to_move_focus_between_i"),
  'node.a11yDescription.keyboardDisabled': t("dependency_content"),
  'node.a11yDescription.ariaLiveMessage': ({ direction }: { direction: string }) => (
    t("moved_to_content_in_the_value_direction", { value1: direction })
  ),
  'edge.a11yDescription.default': t("press_enter_to_select_a_dependency"),
  'controls.ariaLabel': t("dependency_view_controls"),
  'controls.zoomIn.ariaLabel': t("zoom_in_dependency_view"),
  'controls.zoomOut.ariaLabel': t("zoom_out_dependency_view"),
  'controls.fitView.ariaLabel': t("fit_all_dependencies"),
  'controls.interactive.ariaLabel': t("toggle_graph_interaction"),
  'minimap.ariaLabel': t("dependency_minimap"),
  'handle.ariaLabel': t("dependency_connection_position"),
}) satisfies Partial<AriaLabelConfig>;
}


type TooltipPosition = Readonly<{
  x: number;
  y: number;
  below: boolean;
}>;

function positionTooltip(element: HTMLDivElement, { x, y, below }: TooltipPosition): void {
  element.style.left = `${x}px`;
  element.style.top = `${y}px`;
  if (below) element.dataset.below = 'true';
  else delete element.dataset.below;
}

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
  initialSelectedNodeId,
}: Readonly<{
  graph: LocalPreviewGraphViewModelV1;
  layout: DependencyGraphLayout;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  compact: boolean;
  onConflictAction?: DependencyGraphProps['onConflictAction'];
  onSelectedNodeIdChange?: DependencyGraphProps['onSelectedNodeIdChange'];
  initialSelectedNodeId?: string | null;
}>) {
  const t = useTranslations(localPreviewGraphMessages);
  const ariaLabelConfig = useMemo(() => createAriaLabelConfig(t), [t]);
  const disclosureName = useId();
  const { getNodesBounds, setViewport, viewportInitialized, zoomIn, zoomOut } = useReactFlow<
    DependencyGraphFlowNode,
    DependencyGraphFlowEdge
  >();
  const nodesInitialized = useNodesInitialized();
  const viewportWidth = useStore((state) => state.width);
  const viewportHeight = useStore((state) => state.height);
  const minZoomReached = useStore((state) => state.transform[2] <= state.minZoom);
  const maxZoomReached = useStore((state) => state.transform[2] >= state.maxZoom);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [selection, setSelection] = useState<DependencyGraphFocus | null>(() => (
    initialSelectedNodeId ? { kind: 'node', id: initialSelectedNodeId } : null
  ));
  const [hovered, setHovered] = useState<DependencyGraphFocus | null>(null);
  const [tooltipEdgeId, setTooltipEdgeId] = useState<string | null>(null);
  const tooltipPositionRef = useRef<TooltipPosition | null>(null);
  const tooltipElementRef = useRef<HTMLDivElement | null>(null);
  const [pendingConflictNodeId, setPendingConflictNodeId] = useState<string | null>(null);
  const pendingConflictNodeIdRef = useRef<string | null>(null);
  const fitTarget = useRef<DependencyGraphFitTarget | null>('all');
  const preserveViewport = useCallback(() => { fitTarget.current = null; }, []);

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

  // Map diagnostic highlighting synchronously without rerunning layout. While new
  // geometry arrives asynchronously, retain the old frame, selection, and viewport.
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
  // The selected node is reported from the one derived selection, so restored and vanished selections
  // reach the host the same way as clicks.
  const selectedNodeId = currentSelection?.kind === 'node' ? currentSelection.id : null;
  useEffect(() => {
    onSelectedNodeIdChange?.(selectedNodeId);
  }, [onSelectedNodeIdChange, selectedNodeId]);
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
      ariaLabel: localPreviewGraphNodeAccessibleText(node.data.viewModel, t),
      selected: currentSelection?.kind === 'node' && currentSelection.id === node.id,
      data: {
        ...node.data,
        dimmed: neighborhood !== null && !neighborhood.nodeIds.has(node.id),
        conflictAction: conflictAction === null ? null : {
          disabled: pendingConflictNodeId !== null,
          label: localPreviewConflictNodeActionLabel(
            conflictAction,
            localPreviewNodeLabelText(node.data.viewModel.label, t),
            t,
          ),
          pending: pendingConflictNodeId === node.id,
          run: () => requestConflictAction(node.id, conflictAction),
        },
      },
    };
  }), [
    currentSelection,
    highlightedLayout.nodes,
    t,
    neighborhood,
    onConflictAction,
    pendingConflictNodeId,
    requestConflictAction,
  ]);
  const edges = useMemo(() => highlightedLayout.edges.map((edge) => ({
    ...edge,
    ariaLabel: localPreviewGraphEdgeAccessibleText(
      edge.data.viewModel,
      edge.data.sourceLabel,
      edge.data.targetLabel,
      t,
    ),
    selected: currentSelection?.kind === 'edge' && currentSelection.id === edge.id,
    data: {
      ...edge.data,
      dimmed: neighborhood !== null && !neighborhood.edgeIds.has(edge.id),
    },
  })), [currentSelection, highlightedLayout.edges, neighborhood, t]);

  // Static nodes immediately supply complete geometry. After container and pan/zoom
  // mount, fit new topology and follow resizing until the user adjusts the viewport.
  // Highlight, hover, and selection do not reset the user's viewport.
  const structureSignature = useMemo(() => (
    `${layout.nodes.map(({ id }) => id).join(' ')}|${layout.edges.map(({ id }) => id).join(' ')}`
  ), [layout]);
  const viewportReady = viewportInitialized && viewportWidth > 0 && viewportHeight > 0;
  const fittedViewport = useRef<{ structure: string; width: number; height: number } | null>(null);
  const fitDependencies = useCallback((target: DependencyGraphFitTarget) => {
    const options = target === 'all' ? fitViewOptions : fitSelectionOptions;
    const viewport = getViewportForBounds(
      getNodesBounds(target === 'all' ? [...layout.nodes] : [...target]),
      viewportWidth,
      viewportHeight,
      options.minZoom,
      options.maxZoom,
      options.padding,
    );
    // Unlike queued fitView(), this duration-zero update applies immediately. Its
    // synchronous onMove must not turn off following subsequent size changes.
    void setViewport(viewport, { duration: 0 });
    fitTarget.current = target;
    fittedViewport.current = { structure: structureSignature, width: viewportWidth, height: viewportHeight };
  }, [getNodesBounds, layout.nodes, setViewport, structureSignature, viewportHeight, viewportWidth]);
  useEffect(() => {
    if (
      !nodesInitialized
      || !viewportReady
      || (
        fittedViewport.current?.structure === structureSignature
        && fittedViewport.current.width === viewportWidth
        && fittedViewport.current.height === viewportHeight
      )
    ) return;
    const frame = window.requestAnimationFrame(() => {
      const target = fittedViewport.current?.structure === structureSignature ? fitTarget.current : 'all';
      if (target !== null) fitDependencies(target);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [fitDependencies, nodesInitialized, structureSignature, viewportReady, viewportWidth, viewportHeight]);

  const handleNodesChange: OnNodesChange<DependencyGraphFlowNode> = useCallback((changes) => {
    const selected = [...changes].reverse().find((change) => (
      change.type === 'select' && change.selected
    ));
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
  }, []);

  const selectEdge = useCallback((edgeId: string) => {
    setSelection((current) => {
      const next = { kind: 'edge' as const, id: edgeId };
      return sameFocus(current, next) ? current : next;
    });
  }, []);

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

  // Pointer coordinates only move the tooltip. Graph selection and tooltip content
  // remain React state, without rebuilding the graph on every mouse move.
  const moveTooltip = useCallback((event: MouseEvent) => {
    const bounds = containerRef.current!.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    const position = { x, y, below: y < 72 };
    tooltipPositionRef.current = position;
    if (tooltipElementRef.current) positionTooltip(tooltipElementRef.current, position);
  }, []);

  const setTooltipElement = useCallback((element: HTMLDivElement | null) => {
    tooltipElementRef.current = element;
    if (element && tooltipPositionRef.current) positionTooltip(element, tooltipPositionRef.current);
  }, []);

  const handleEdgeEnter = useCallback((event: MouseEvent, edge: DependencyGraphFlowEdge) => {
    setHovered({ kind: 'edge', id: edge.id });
    moveTooltip(event);
    setTooltipEdgeId(edge.id);
  }, [moveTooltip]);

  const clearHover = useCallback(() => {
    setHovered(null);
    tooltipPositionRef.current = null;
    setTooltipEdgeId(null);
  }, []);

  const handleNodeEnter = useCallback((_: MouseEvent, node: DependencyGraphFlowNode) => {
    setHovered({ kind: 'node', id: node.id });
  }, []);

  const handleEdgeClick = useCallback((event: MouseEvent, edge: DependencyGraphFlowEdge) => {
    // Selection is handled by onEdgesChange; click adds only the touch-friendly detail tooltip.
    moveTooltip(event);
    setTooltipEdgeId(edge.id);
  }, [moveTooltip]);

  const clearSelection = useCallback(() => {
    setSelection(null);
    tooltipPositionRef.current = null;
    setTooltipEdgeId(null);
  }, []);

  const handleKeyDown = useCallback((event: ReactKeyboardEvent) => {
    if (event.key === 'Escape') clearSelection();
    // React Flow's window-level Space handler otherwise cancels native disclosure activation.
    if (event.key === ' ' && event.target instanceof HTMLElement && event.target.tagName === 'SUMMARY') {
      event.stopPropagation();
    }
  }, [clearSelection]);

  const handlePaneClick = clearSelection;

  const focusSelection = useCallback(() => {
    if (!currentSelection) return;
    const focusNodes = currentSelection.kind === 'node'
      ? [currentSelection.id]
      : layout.edges
          .filter(({ id }) => id === currentSelection.id)
          .flatMap(({ source, target }) => [source, target]);
    if (focusNodes.length === 0) return;
    fitDependencies(focusNodes);
  }, [currentSelection, fitDependencies, layout.edges]);

  const tooltipEdge = tooltipEdgeId
    ? layout.edges.find(({ id }) => id === tooltipEdgeId) ?? null
    : null;
  const tooltipContent = useMemo(
    () => tooltipEdge ? dependencyGraphEdgeTooltip(tooltipEdge.data, t) : null,
    [tooltipEdge, t],
  );

  return (
    <div
      className={styles.dependencyGraph__viewport}
      onKeyDown={handleKeyDown}
      onMouseLeave={clearHover}
      ref={containerRef}
    >
      {currentSelection ? null : (
        <p className={styles.dependencyGraph__hint}>{t("select_content_or_a_dependency_to_view_details")}</p>
      )}
      <ReactFlow<DependencyGraphFlowNode, DependencyGraphFlowEdge>
        aria-label={t("local_configuration_content_and_dependencies")}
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
        onEdgeMouseMove={moveTooltip}
        onEdgesChange={handleEdgesChange}
        onNodeMouseEnter={handleNodeEnter}
        onNodeMouseLeave={clearHover}
        onNodesChange={handleNodesChange}
        onMove={preserveViewport}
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
          <DependencyGraphLegend defaultOpen={!compact} disclosureName={disclosureName} />
        </Panel>
        <Panel
          aria-label={t("dependency_view_controls")}
          className={styles.dependencyGraph__controls}
          position="bottom-right"
          role="group"
        >
          <button
            aria-label={t("zoom_in_dependency_view")}
            className={styles.dependencyGraph__control}
            disabled={maxZoomReached}
            onClick={() => {
              preserveViewport();
              void zoomIn({ duration: 120 });
            }}
            title={t("zoom_in_dependency_view")}
            type="button"
          >
            <Plus aria-hidden="true" />
          </button>
          <button
            aria-label={t("zoom_out_dependency_view")}
            className={styles.dependencyGraph__control}
            disabled={minZoomReached}
            onClick={() => {
              preserveViewport();
              void zoomOut({ duration: 120 });
            }}
            title={t("zoom_out_dependency_view")}
            type="button"
          >
            <Minus aria-hidden="true" />
          </button>
          <button
            aria-label={t("fit_all_dependencies")}
            className={styles.dependencyGraph__control}
            onClick={() => fitDependencies('all')}
            title={t("fit_all_dependencies")}
            type="button"
          >
            <Maximize aria-hidden="true" />
          </button>
          <button
            aria-label={t("locate_selected_content_or_dependency")}
            className={styles.dependencyGraph__control}
            disabled={!currentSelection}
            onClick={focusSelection}
            title={t("locate_selected_content_or_dependency")}
            type="button"
          >
            <LocateFixed aria-hidden="true" />
          </button>
        </Panel>
        <Panel position="bottom-left">
          <details className={styles.dependencyGraph__minimapDisclosure} name={disclosureName} open={compact}>
            <summary
              aria-label={t("toggle_minimap")}
              className={styles.dependencyGraph__minimapToggle}
              title={t("toggle_minimap")}
            >
              <span className={styles.dependencyGraph__minimapExpand}>
                <Map aria-hidden="true" />{t("minimap")}
              </span>
              <span className={styles.dependencyGraph__minimapMinimize}>
                <Minus aria-hidden="true" />
              </span>
            </summary>
            <MiniMap
              aria-label={t("dependency_minimap")}
              className={styles.dependencyGraph__minimap}
              nodeColor={(node: DependencyGraphFlowNode) => (
                node.data.attention === 'none' ? 'var(--text-faint)' : 'var(--error)'
              )}
              nodeStrokeColor="var(--line-strong)"
              pannable
              zoomable
            />
          </details>
        </Panel>
      </ReactFlow>
      {tooltipContent ? (
        <DependencyGraphTooltip
          ref={setTooltipElement}
          tooltip={tooltipContent}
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
  initialSelectedNodeId,
  children,
}: DependencyGraphProps) {
  const t = useTranslations(localPreviewGraphMessages);
  const layout = useDependencyGraphLayout(graph);

  return (
    <div
      className={styles.dependencyGraph__canvas}
      data-compact={compact || undefined}
    >
      {layout ? (
        <ReactFlowProvider>
          <DependencyGraphFlow
            compact={compact}
            graph={graph}
            layout={layout}
            onConflictAction={onConflictAction}
            onSelectedNodeIdChange={onSelectedNodeIdChange}
            initialSelectedNodeId={initialSelectedNodeId}
            overlay={overlay}
          />
        </ReactFlowProvider>
      ) : (
        <p className={styles.dependencyGraph__loading} role="status">
          {t("arranging_dependencies")}</p>
      )}
      {children}
    </div>
  );
}
