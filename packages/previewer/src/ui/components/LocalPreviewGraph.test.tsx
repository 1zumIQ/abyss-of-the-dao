/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { createElement, type ComponentType, type KeyboardEvent, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphEdgeViewModelV1,
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewGraphComponentChoiceV1,
  LocalPreviewGraphViewModelV1,
} from '@daoyuan/previewer/view-model';

import type {
  DependencyGraphFlowEdge,
  DependencyGraphFlowNode,
} from './dependency-graph/dependency-graph-layout';

type NodeChangeHandler = (changes: readonly Readonly<{
  type: 'select';
  id: string;
  selected: boolean;
}>[]) => void;

type CapturedReactFlowProps = Readonly<{
  nodes: readonly DependencyGraphFlowNode[];
  edges: readonly DependencyGraphFlowEdge[];
  nodesDraggable: boolean;
  nodesConnectable: boolean;
  nodesFocusable: boolean;
  edgesFocusable: boolean;
  edgesReconnectable: boolean;
  elementsSelectable: boolean;
  deleteKeyCode: null;
  multiSelectionKeyCode: null;
  ariaLabelConfig: Readonly<Record<string, unknown>>;
  nodeTypes: Readonly<Record<string, ComponentType>>;
  onNodesChange?: NodeChangeHandler;
  onEdgeMouseEnter?: (event: unknown, edge: DependencyGraphFlowEdge) => void;
  onEdgeMouseLeave?: (event: unknown, edge: DependencyGraphFlowEdge) => void;
  onEdgeClick?: (event: unknown, edge: DependencyGraphFlowEdge) => void;
  onPaneClick?: () => void;
  children?: ReactNode;
  'aria-label'?: string;
}>;

const mocks = vi.hoisted(() => ({
  setViewport: vi.fn(() => Promise.resolve(true)),
  zoomIn: vi.fn(() => Promise.resolve(true)),
  zoomOut: vi.fn(() => Promise.resolve(true)),
  nodesInitialized: true,
  viewportInitialized: true,
  viewportMeasured: true,
}));

vi.mock('@xyflow/react', () => {
  function ReactFlow(props: CapturedReactFlowProps) {
    return (
      <div aria-label={props['aria-label']} role="application">
        {props.nodes.map((node) => {
          const Node = props.nodeTypes[node.type!]! as ComponentType<Readonly<{
            data: DependencyGraphFlowNode['data'];
            id: string;
            selected: boolean;
            type: DependencyGraphFlowNode['type'];
          }>>;
          return (
            <div
              aria-label={node.ariaLabel}
              key={node.id}
              onClick={() => {
                props.onNodesChange?.([{
                  type: 'select',
                  id: node.id,
                  selected: true,
                }]);
              }}
              onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
                if (event.key === 'Enter') {
                  props.onNodesChange?.([{
                    type: 'select',
                    id: node.id,
                    selected: true,
                  }]);
                }
              }}
              role="button"
              tabIndex={0}
            >
              <Node
                data={node.data}
                id={node.id}
                selected={node.selected ?? false}
                type={node.type}
              />
            </div>
          );
        })}
        {props.edges.map((edge) => (
          <button
            aria-label={edge.ariaLabel}
            key={edge.id}
            onClick={(event) => props.onEdgeClick?.(event, edge)}
            onMouseEnter={(event) => props.onEdgeMouseEnter?.(event, edge)}
            onMouseLeave={(event) => props.onEdgeMouseLeave?.(event, edge)}
            type="button"
          />
        ))}
        {props.children}
      </div>
    );
  }

  return {
    BaseEdge: () => null,
    getViewportForBounds: () => ({ x: 0, y: 0, zoom: 1 }),
    Handle: () => null,
    MarkerType: { ArrowClosed: 'arrowclosed' },
    MiniMap: ({ 'aria-label': ariaLabel }: Readonly<{ 'aria-label'?: string }>) => (
      <div aria-label={ariaLabel} role="img" />
    ),
    Panel: ({
      children,
      position: _position,
      ...rest
    }: Readonly<{ children?: ReactNode; position?: string } & Record<string, unknown>>) => (
      <div {...rest}>{children}</div>
    ),
    Position: { Left: 'left', Right: 'right' },
    ReactFlow,
    ReactFlowProvider: ({ children }: Readonly<{ children?: ReactNode }>) => children,
    useNodesInitialized: () => mocks.nodesInitialized,
    useReactFlow: () => ({
      getNodesBounds: () => ({ x: 0, y: 0, width: 400, height: 200 }),
      setViewport: mocks.setViewport,
      viewportInitialized: mocks.viewportInitialized,
      zoomIn: mocks.zoomIn,
      zoomOut: mocks.zoomOut,
    }),
    useStore: (selector: (state: {
      width: number;
      height: number;
      transform: readonly [number, number, number];
      minZoom: number;
      maxZoom: number;
    }) => unknown) => selector({
      width: mocks.viewportMeasured ? 900 : 0,
      height: mocks.viewportMeasured ? 600 : 0,
      transform: [0, 0, 1],
      minZoom: 0.2,
      maxZoom: 1.8,
    }),
  };
});

import { HEADER_STAT_ICONS, LocalPreviewGraph } from './LocalPreviewGraph';

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  mocks.nodesInitialized = true;
  mocks.viewportInitialized = true;
  mocks.viewportMeasured = true;
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function node(
  nodeId: string,
  kind: 'component' | 'package',
): LocalPreviewGraphNodeViewModelV1 {
  return {
    nodeId,
    kind,
    ownerId: nodeId.split(':').slice(1).join(':'),
    packageType: kind === 'package' ? 'dlc' : null,
    componentRole: kind === 'component' ? 'ordinary' : null,
    label: { kind: 'named' as const, name: kind === 'component' ? '道源核心' : '功能包' },
    required: kind === 'component',
    canChangeMembership: kind === 'package',
    membership: { actual: true, proposed: true },
    versions: { actual: '1.0.0', proposed: '1.0.0' },
    availableUpdateVersion: null,
    runtimeStatus: { actual: 'enabled', proposed: 'enabled' },
    availability: {
      actual: kind === 'package' ? 'available' : null,
      proposed: kind === 'package' ? 'available' : null,
    },
    change: 'preserved',
    changedEntryCount: 0,
    hardPinned: false,
    hardExcluded: false,
    provenance: kind === 'package' ? 'actual' : null,
    attention: 'none',
    blocked: false,
    diagnosticCodes: [],
    statusTokens: ['actual', 'proposed'],
    statusLabels: ['runtime-enabled', kind === 'component' ? 'activated' : 'installed'],
  };
}

function graphFixture(
  nodesOverride?: readonly LocalPreviewGraphNodeViewModelV1[],
  componentChoices: readonly LocalPreviewGraphComponentChoiceV1[] = [],
): LocalPreviewGraphViewModelV1 {
  const nodes = nodesOverride ?? [
    node('component:daoyuan.core', 'component'),
    node('package:dlc:daoyuan.feature', 'package'),
  ];
  const edges: readonly LocalPreviewGraphEdgeViewModelV1[] = nodes.length < 2 ? [] : [{
    edgeId: 'conflict:component:daoyuan.core<->package:dlc:daoyuan.feature',
    kind: 'conflict',
    sourceNodeId: nodes[0]!.nodeId,
    targetNodeId: nodes[1]!.nodeId,
    declarations: {
      actual: [],
      proposed: [{
        declaredByNodeId: nodes[1]!.nodeId,
        targetNodeId: nodes[0]!.nodeId,
        range: '^1.0.0',
      }],
    },
    change: 'added',
    presence: { actual: 'absent', proposed: 'installed' },
    satisfaction: { actual: 'absent', proposed: 'conflicting' },
    verification: 'verified',
    attention: 'conflict',
    statusLabels: ['conflicting'],
  }];
  return {
    nodes,
    edges,
    unresolvedRelations: [],
    componentChoices,
    verdict: {
      status: 'no-verdict',
      verdict: null,
      reason: 'checking',
      diagnosticCodes: [],
    },
    summary: {
      nodeCount: nodes.length,
      edgeCount: edges.length,
      addedNodes: 0,
      removedNodes: 0,
      changedNodes: 0,
      conflictNodes: 0,
      blockedNodes: 0,
      unresolvedRelations: 0,
      componentsToActivate: 0,
      rolePoolSwitches: 0,
      packagesToInstall: 0,
      componentsToDeactivate: 0,
      packagesToUninstall: 0,
    },
  };
}

function checkingOverlay(): LocalPreviewDiagnosticOverlayViewModelV1 {
  return {
    state: 'checking',
    ariaLive: 'polite',
    items: [],
    minimumConflict: null,
    highlightedNodeIds: [],
    highlightedEdgeIds: [],
    highlightedUnresolvedRelationIds: [],
  };
}

async function renderGraph(
  props?: Partial<Parameters<typeof LocalPreviewGraph>[0]>,
) {
  render(
    <LocalPreviewGraph
      graph={graphFixture()}
      overlay={checkingOverlay()}
      {...props}
    />,
  );
  // ELK canvas layout is asynchronous; allow extra time under concurrent verification load.
  return screen.findByRole('application', {
    name: "Local configuration content and dependencies",
  }, { timeout: 15_000 });
}

describe('LocalPreviewGraph', () => {
  it('shows an accessible update marker beside an installed package version', async () => {
    await renderGraph({ graph: graphFixture([{
      ...node('package:dlc:daoyuan.feature', 'package'),
      availableUpdateVersion: '1.0.1',
    }]) });
    expect(screen.getByRole('img', { name: "Update available: v1.0.1" })).toBeVisible();
    expect(screen.getByText('v1.0.0')).toBeVisible();
  });

  it('updates graph labels, open tooltips and inactive controls in the active locale', async () => {
    const authoredName = '作者自定名称 · Authored extension';
    const graph = graphFixture([
      {
        ...node('component:private.missing', 'component'),
        label: { kind: 'unrecognized', subject: 'component' },
      },
      {
        ...node('package:dlc:private.withdrawn', 'package'),
        label: { kind: 'unrecognized', subject: 'withdrawn-package' },
      },
      {
        ...node('package:dlc:private.unknown', 'package'),
        label: { kind: 'unrecognized', subject: 'package' },
      },
      {
        ...node('package:dlc:private.authored', 'package'),
        label: { kind: 'named', name: authoredName },
      },
    ], [{
      nodeId: 'component:private.inactive',
      ownerId: 'private.inactive',
      label: { kind: 'unrecognized', subject: 'component' },
      version: '1.0.0',
      action: 'activate',
      actionable: true,
    }]);
    render(
      <LocaleProvider>
        <LocalPreviewGraph graph={graph} overlay={checkingOverlay()} />
      </LocaleProvider>,
    );

    try {
      const canvas = await screen.findByRole('application', undefined, { timeout: 15_000 });
      expect(within(canvas).getByRole('button', {
        name: 'Unrecognized extension, Runtime enabled, Installed',
      })).toBeInTheDocument();
      expect(within(canvas).getByRole('button', {
        name: `${authoredName}, Runtime enabled, Installed`,
      })).toBeInTheDocument();
      fireEvent.mouseEnter(within(canvas).getByRole('button', {
        name: 'Conflict: Unrecognized character card component and Withdrawn extension; Conflicting',
      }));
      expect(screen.getByRole('tooltip')).toHaveTextContent(
        'Unrecognized character card component → Withdrawn extension',
      );
      const inactive = screen.getByRole('group', { name: 'Inactive components' });
      fireEvent.click(within(inactive).getByText('Inactive components'));
      const activate = within(inactive).getByRole('button', {
        name: 'Activate Unrecognized character card component',
      });

      act(() => setClientLocale('zh'));

      expect(within(canvas).getByRole('button', {
        name: '未识别的扩展，运行已启用，已安装',
      })).toBeInTheDocument();
      expect(within(canvas).getByRole('button', {
        name: `${authoredName}，运行已启用，已安装`,
      })).toBeInTheDocument();
      expect(within(canvas).getByRole('button', {
        name: '冲突：未识别的角色卡组件 与 已撤回的扩展；存在冲突',
      })).toBeInTheDocument();
      expect(screen.getByRole('tooltip')).toHaveTextContent('未识别的角色卡组件 → 已撤回的扩展');
      expect(activate).toHaveAccessibleName('激活 未识别的角色卡组件');
      expect(screen.getByText(/^依赖图共 4 个节点、1 条关系；准备激活组件 0 项/u)).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(/private\.|Unrecognized|Withdrawn extension/u);
    } finally {
      act(() => setClientLocale('en'));
    }
  });

  it('preserves keyboard focus and lets the user select a node', async () => {
    const onSelectedNodeIdChange = vi.fn();
    await renderGraph({ onSelectedNodeIdChange });

    expect(screen.getByRole('button', { name: "Locate selected content or dependency" }))
      .toBeDisabled();

    const graphNode = screen.getByRole('button', {
      name: "道源核心, Runtime enabled, Activated",
    });
    graphNode.focus();
    expect(graphNode).toHaveFocus();
    fireEvent.keyDown(graphNode, { key: 'Enter' });
    expect(onSelectedNodeIdChange).toHaveBeenCalledWith('component:daoyuan.core');

    const focusButton = screen.getByRole('button', {
      name: "Locate selected content or dependency",
    });
    expect(focusButton).toBeEnabled();
  });

  it('starts with the node its host restored and reports it like a click', async () => {
    const onSelectedNodeIdChange = vi.fn();
    await renderGraph({ initialSelectedNodeId: 'component:daoyuan.core', onSelectedNodeIdChange });

    await waitFor(() => expect(onSelectedNodeIdChange).toHaveBeenLastCalledWith('component:daoyuan.core'));
    expect(screen.getByRole('button', { name: "Locate selected content or dependency" })).toBeEnabled();
  });

  it('drops a restored node that is no longer in the graph', async () => {
    const onSelectedNodeIdChange = vi.fn();
    await renderGraph({ initialSelectedNodeId: 'component:daoyuan.removed', onSelectedNodeIdChange });

    expect(onSelectedNodeIdChange).toHaveBeenLastCalledWith(null);
    expect(screen.getByRole('button', { name: "Locate selected content or dependency" })).toBeDisabled();
  });

  it('lets users exit either actionable conflict endpoint without selecting it', async () => {
    const onConflictAction = vi.fn(async () => true);
    const onSelectedNodeIdChange = vi.fn();
    const component = {
      ...node('component:daoyuan.statusbar', 'component'),
      label: { kind: 'named' as const, name: 'MVU 状态栏' },
      required: false,
      canChangeMembership: true,
      attention: 'conflict' as const,
      blocked: true,
    };
    const extension = {
      ...node('package:mod:publisher.custom-statusbar', 'package'),
      packageType: 'mod' as const,
      label: { kind: 'named' as const, name: '自定义 MVU 状态栏' },
      canChangeMembership: true,
      attention: 'conflict' as const,
      blocked: true,
    };

    await renderGraph({
      graph: graphFixture([component, extension]),
      onConflictAction,
      onSelectedNodeIdChange,
    });

    fireEvent.click(screen.getByText('MVU 状态栏'));
    expect(onSelectedNodeIdChange).toHaveBeenCalledWith(component.nodeId);
    onSelectedNodeIdChange.mockClear();

    fireEvent.click(screen.getByRole('button', { name: "Deactivate MVU 状态栏" }));
    await waitFor(() => expect(onConflictAction).toHaveBeenCalledWith({
      kind: 'deactivate-component',
      componentId: 'daoyuan.statusbar',
    }));
    expect(onSelectedNodeIdChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', {
      name: "Remove 自定义 MVU 状态栏",
    }));
    await waitFor(() => expect(onConflictAction).toHaveBeenCalledWith({
      kind: 'remove-package',
      packageId: 'mod:publisher.custom-statusbar',
    }));
    expect(onSelectedNodeIdChange).not.toHaveBeenCalled();
  });

  it('does not invent a conflict action for immutable or unrelated nodes', async () => {
    const onConflictAction = vi.fn(async () => true);
    const immutableConflict = {
      ...node('component:daoyuan.core', 'component'),
      attention: 'conflict' as const,
      blocked: true,
      canChangeMembership: false,
    };
    const removableButHealthy = {
      ...node('package:mod:publisher.healthy', 'package'),
      packageType: 'mod' as const,
      label: { kind: 'named' as const, name: '正常扩展' },
      canChangeMembership: true,
    };

    await renderGraph({
      graph: graphFixture([immutableConflict, removableButHealthy]),
      onConflictAction,
    });

    expect(screen.queryByRole('button', { name: "Deactivate 道源核心" }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Remove 正常扩展" }))
      .not.toBeInTheDocument();
  });

  it('serializes conflict exits and labels a proposed-only package as cancellation', async () => {
    let finishAction!: (applied: boolean) => void;
    const onConflictAction = vi.fn(() => new Promise<boolean>((resolve) => {
      finishAction = resolve;
    }));
    const component = {
      ...node('component:daoyuan.statusbar', 'component'),
      label: { kind: 'named' as const, name: 'MVU 状态栏' },
      required: false,
      canChangeMembership: true,
      attention: 'conflict' as const,
      blocked: true,
    };
    const pendingExtension = {
      ...node('package:mod:publisher.pending-statusbar', 'package'),
      packageType: 'mod' as const,
      label: { kind: 'named' as const, name: '候选状态栏' },
      canChangeMembership: true,
      membership: { actual: false, proposed: true },
      versions: { actual: null, proposed: '1.0.0' },
      provenance: 'user' as const,
      attention: 'conflict' as const,
      blocked: true,
    };

    await renderGraph({
      graph: graphFixture([component, pendingExtension]),
      onConflictAction,
    });

    const cancel = screen.getByRole('button', { name: "Cancel installation of 候选状态栏" });
    fireEvent.click(cancel);
    await waitFor(() => expect(onConflictAction).toHaveBeenCalledWith({
      kind: 'cancel-package-install',
      packageId: 'mod:publisher.pending-statusbar',
    }));
    expect(cancel).toBeDisabled();
    expect(cancel).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: "Deactivate MVU 状态栏" })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: "Deactivate MVU 状态栏" }));
    expect(onConflictAction).toHaveBeenCalledTimes(1);

    finishAction(true);
    await waitFor(() => expect(cancel).toBeEnabled());
  });

  it('keeps dependency-chain guidance beside the legend title on demand', async () => {
    const canvas = await renderGraph();

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const help = within(canvas).getByRole('button', {
      name: "View help for Dependency legend",
    });
    act(() => {
      help.focus();
    });

    expect(await screen.findByRole('tooltip')).toHaveTextContent(/related content/);
  });

  it('waits for nodes and a measured viewport, then refits only for structure changes', async () => {
    const frames = new Map<number, FrameRequestCallback>();
    let nextFrameId = 0;
    const requestFrame = vi.spyOn(window, 'requestAnimationFrame')
      .mockImplementation((callback) => {
        const frameId = ++nextFrameId;
        frames.set(frameId, callback);
        return frameId;
      });
    const cancelFrame = vi.spyOn(window, 'cancelAnimationFrame')
      .mockImplementation((frameId) => {
        frames.delete(frameId);
      });
    const initialGraph = graphFixture();
    mocks.nodesInitialized = false;
    mocks.viewportInitialized = false;
    mocks.viewportMeasured = false;
    const { rerender, unmount } = render(
      <LocalPreviewGraph graph={initialGraph} overlay={checkingOverlay()} />,
    );
    await screen.findByRole('application', { name: "Local configuration content and dependencies" }, {
      timeout: 15_000,
    });

    expect(requestFrame).not.toHaveBeenCalled();
    expect(mocks.setViewport).not.toHaveBeenCalled();

    mocks.nodesInitialized = true;
    rerender(
      <LocalPreviewGraph graph={initialGraph} overlay={checkingOverlay()} />,
    );
    expect(requestFrame).not.toHaveBeenCalled();

    mocks.viewportInitialized = true;
    rerender(
      <LocalPreviewGraph graph={initialGraph} overlay={checkingOverlay()} />,
    );
    expect(requestFrame).not.toHaveBeenCalled();

    mocks.viewportMeasured = true;
    rerender(
      <LocalPreviewGraph graph={initialGraph} overlay={checkingOverlay()} />,
    );
    await waitFor(() => expect(requestFrame).toHaveBeenCalledTimes(1));

    const initialFrame = frames.entries().next().value;
    expect(initialFrame).toBeDefined();
    act(() => {
      frames.delete(initialFrame![0]);
      initialFrame![1](16);
    });
    expect(mocks.setViewport).toHaveBeenCalledTimes(1);

    rerender(
      <LocalPreviewGraph
        graph={graphFixture([
          ...initialGraph.nodes,
          {
            ...node('package:mod:daoyuan.extra', 'package'),
            packageType: 'mod',
            label: { kind: 'named' as const, name: '额外功能包' },
          },
        ])}
        overlay={checkingOverlay()}
      />,
    );

    await waitFor(() => expect(requestFrame).toHaveBeenCalledTimes(2));
    expect(mocks.setViewport).toHaveBeenCalledTimes(1);

    const structureFrame = frames.entries().next().value;
    expect(structureFrame).toBeDefined();
    act(() => {
      frames.delete(structureFrame![0]);
      structureFrame![1](32);
    });
    expect(mocks.setViewport).toHaveBeenCalledTimes(2);

    rerender(
      <LocalPreviewGraph
        graph={graphFixture(initialGraph.nodes.slice(0, 1))}
        overlay={checkingOverlay()}
      />,
    );
    await waitFor(() => expect(requestFrame).toHaveBeenCalledTimes(3));
    const pendingFrameId = nextFrameId;

    unmount();

    expect(cancelFrame).toHaveBeenCalledWith(pendingFrameId);
    expect(frames.has(pendingFrameId)).toBe(false);
    expect(mocks.setViewport).toHaveBeenCalledTimes(2);

  });

  it('reveals edge details on demand through a hover tooltip', async () => {
    const canvas = await renderGraph();

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    fireEvent.mouseEnter(within(canvas).getByRole('button', {
      name: "Conflict: 道源核心 and 功能包; Conflicting",
    }));

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('道源核心 → 功能包');
    expect(tooltip).toHaveTextContent("Conflicting");
    expect(tooltip).toHaveTextContent('^1.0.0');

    fireEvent.mouseLeave(within(canvas).getByRole('button', {
      name: "Conflict: 道源核心 and 功能包; Conflicting",
    }));
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  it('separates component activation from role-pool switching and package installation', async () => {
    const selectComponent = vi.fn(async () => true);
    render(
      <LocalPreviewGraph
        graph={graphFixture(undefined, [
          {
            nodeId: 'component:daoyuan.regex.foundation',
            ownerId: 'daoyuan.regex.foundation',
            label: { kind: 'named' as const, name: '基础正则' },
            version: '5.3.0',
            action: 'activate',
            actionable: true,
          },
          {
            nodeId: 'component:daoyuan.regex.workshop_character_injection',
            ownerId: 'daoyuan.regex.workshop_character_injection',
            label: { kind: 'named' as const, name: "Workshop Character Pool Injection" },
            version: '5.3.0',
            action: 'switch-role-pool',
            actionable: true,
          },
        ] as readonly LocalPreviewGraphComponentChoiceV1[])}
        selectComponent={selectComponent}
        overlay={checkingOverlay()}
      />,
    );

    const inactiveRegion = screen.getByRole('group', { name: "Inactive components" });
    const rolePoolRegion = screen.getByRole('group', { name: "Other options" });
    expect(inactiveRegion).not.toHaveAttribute('open');
    expect(rolePoolRegion).not.toHaveAttribute('open');
    expect(screen.getByText("2 content items")).toBeInTheDocument();
    await screen.findByRole('application', {
      name: "Local configuration content and dependencies",
    }, { timeout: 15_000 });
    expect(screen.getByRole('button', {
      name: "功能包, Runtime enabled, Installed",
    })).toBeInTheDocument();

    fireEvent.click(within(inactiveRegion).getByText("Inactive components"));
    fireEvent.click(within(rolePoolRegion).getByText("Other options"));

    expect(inactiveRegion).toHaveAttribute('open');
    expect(rolePoolRegion).toHaveAttribute('open');
    await act(async () => {
      fireEvent.click(within(inactiveRegion).getByRole('button', {
        name: "Activate 基础正则",
      }));
    });
    await waitFor(() => expect(selectComponent).toHaveBeenCalledWith(
      'daoyuan.regex.foundation',
    ));
    await waitFor(() => expect(within(rolePoolRegion).getByRole('button', {
      name: "Switch to Workshop Character Pool Injection",
    })).toBeEnabled());
    await act(async () => {
      fireEvent.click(within(rolePoolRegion).getByRole('button', {
        name: "Switch to Workshop Character Pool Injection",
      }));
    });
    expect(selectComponent).toHaveBeenCalledWith(
      'daoyuan.regex.workshop_character_injection',
    );
  });

  it('announces pending and unavailable component activation states', async () => {
    const selectComponent = vi.fn(() => new Promise<boolean>(() => undefined));
    const view = render(
      <LocalPreviewGraph
        graph={graphFixture(undefined, [
          {
            nodeId: 'component:daoyuan.worldbook.encounter',
            ownerId: 'daoyuan.worldbook.encounter',
            label: { kind: 'named' as const, name: '仙界动态相遇' },
            version: '5.3.0',
            action: 'activate',
            actionable: true,
          },
          {
            nodeId: 'component:daoyuan.worldbook.unsafe',
            ownerId: 'daoyuan.worldbook.unsafe',
            label: { kind: 'named' as const, name: '待确认组件' },
            version: '5.3.0',
            action: 'activate',
            actionable: false,
          },
        ])}
        selectComponent={selectComponent}
        overlay={checkingOverlay()}
      />,
    );

    await view.findByRole('application', { name: "Local configuration content and dependencies" });

    const region = view.getByRole('group', { name: "Inactive components" });
    fireEvent.click(within(region).getByText("Inactive components"));
    fireEvent.click(within(region).getByRole('button', {
      name: "Activate 仙界动态相遇",
    }));

    expect(within(region).getByRole('button', {
      name: "Activating 仙界动态相遇",
    })).toBeDisabled();
    expect(within(region).getByText("Cannot activate now")).toBeInTheDocument();
    expect(selectComponent).toHaveBeenCalledWith('daoyuan.worldbook.encounter');
  });

  it('shows the checking state and header stats without color-only meaning', async () => {
    await renderGraph({
      headerStats: [
        { id: 'character-card', label: "Character card", value: "Loaded" },
        { id: 'core', label: "Core", value: 'v5.2.0' },
      ],
    });

    expect(screen.getByRole("heading", { name: "Checking" })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText("Character card")).toBeInTheDocument();
    expect(screen.getByText('v5.2.0')).toBeInTheDocument();
  });

  // The bug this guards: icons were chosen by matching the rendered English label, so every Chinese stat fell
  // back to one glyph. Rendering localized labels proves the glyph follows the id, not the copy.
  it('chooses each stat glyph by its stable id, not its translated label', async () => {
    const ids = Object.keys(HEADER_STAT_ICONS) as (keyof typeof HEADER_STAT_ICONS)[];
    // Expected glyph per id, captured from the same map the component renders, so one shared source of truth.
    const expected = new Map(ids.map((id) => {
      const probe = render(createElement(HEADER_STAT_ICONS[id]));
      const glyph = probe.container.querySelector('svg')?.getAttribute('class') ?? '';
      probe.unmount();
      return [id, glyph];
    }));

    await renderGraph({
      headerStats: ids.map((id) => ({ id, label: `已翻译的 ${id}`, value: '1' })),
    });

    const stats = screen.getByLabelText("Local preview statistics");
    const rendered = new Set(ids.map((id) => {
      const glyph = within(stats).getByText(`已翻译的 ${id}`).closest('div')?.querySelector('svg');
      return glyph?.getAttribute('class') ?? '';
    }));
    // Distinct glyphs: a label-based fallback would collapse every cell onto one icon.
    expect(rendered.size).toBe(ids.length);
    for (const id of ids) {
      const glyph = within(stats).getByText(`已翻译的 ${id}`).closest('div')?.querySelector('svg');
      expect(glyph?.getAttribute('class')).toBe(expected.get(id));
    }
  });

  it('renders an explicit empty state instead of an empty canvas', () => {
    render(<LocalPreviewGraph graph={graphFixture([])} overlay={checkingOverlay()} />);

    expect(screen.queryByRole('application', { name: "Local configuration content and dependencies" }))
      .not.toBeInTheDocument();
    expect(screen.getByText("No active dependencies")).toBeInTheDocument();
    expect(screen.getByText(/no active components or installed extensions/i)).toBeInTheDocument();
  });
});
