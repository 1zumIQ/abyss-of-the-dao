/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentType, KeyboardEvent, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphEdgeViewModelV1,
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewGraphComponentChoiceV1,
  LocalPreviewGraphViewModelV1,
} from '@/modules/local-preview/ui/view-model';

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
  latestProps: null as CapturedReactFlowProps | null,
  fitView: vi.fn(() => Promise.resolve(true)),
  nodesInitialized: true,
  viewportInitialized: true,
  viewportMeasured: true,
}));

vi.mock('@xyflow/react', async () => {
  const React = await import('react');

  function ReactFlow(props: CapturedReactFlowProps) {
    mocks.latestProps = props;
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
    ControlButton: ({
      children,
      ...rest
    }: Readonly<{ children?: ReactNode } & Record<string, unknown>>) => (
      <button type="button" {...rest}>{children}</button>
    ),
    Controls: ({
      'aria-label': ariaLabel,
      children,
      showInteractive,
    }: Readonly<{
      'aria-label'?: string;
      children?: ReactNode;
      showInteractive?: boolean;
    }>) => (
      <div
        aria-label={ariaLabel}
        data-show-interactive={String(showInteractive)}
        data-testid="flow-controls"
        role="group"
      >
        {children}
      </div>
    ),
    Handle: () => null,
    MarkerType: { ArrowClosed: 'arrowclosed' },
    MiniMap: ({ 'aria-label': ariaLabel }: Readonly<{ 'aria-label'?: string }>) => (
      <div aria-label={ariaLabel} role="img" />
    ),
    Panel: ({ children }: Readonly<{ children?: ReactNode }>) => children,
    Position: { Left: 'left', Right: 'right' },
    ReactFlow,
    ReactFlowProvider: ({ children }: Readonly<{ children?: ReactNode }>) => children,
    useNodesInitialized: () => mocks.nodesInitialized,
    useReactFlow: () => ({
      fitView: mocks.fitView,
      viewportInitialized: mocks.viewportInitialized,
    }),
    useStore: (selector: (state: { width: number; height: number }) => unknown) => selector({
      width: mocks.viewportMeasured ? 900 : 0,
      height: mocks.viewportMeasured ? 600 : 0,
    }),
  };
});

import { LocalPreviewGraph } from './LocalPreviewGraph';

beforeEach(() => {
  mocks.nodesInitialized = true;
  mocks.viewportInitialized = true;
  mocks.viewportMeasured = true;
});

afterEach(() => vi.restoreAllMocks());

function node(
  nodeId: string,
  kind: 'component' | 'package',
): LocalPreviewGraphNodeViewModelV1 {
  const membershipLabel = kind === 'component' ? '已激活' : '已安装';
  return {
    nodeId,
    kind,
    ownerId: nodeId.split(':').slice(1).join(':'),
    packageType: kind === 'package' ? 'dlc' : null,
    componentRole: kind === 'component' ? 'ordinary' : null,
    title: kind === 'component' ? '道源核心' : '功能包',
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
    statusLabels: ['运行已启用', membershipLabel],
    accessibleText: `${kind === 'component' ? '道源核心' : '功能包'}，运行已启用，${membershipLabel}`,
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
    statusLabels: ['存在冲突'],
    accessibleText: '冲突：道源核心与功能包；存在冲突',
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
      accessibleText: `依赖图共 ${nodes.length} 个节点、${edges.length} 条关系`,
    },
  };
}

function checkingOverlay(): LocalPreviewDiagnosticOverlayViewModelV1 {
  return {
    state: 'checking',
    title: '正在检查',
    description: '完整结论将在全部检查完成后显示。',
    ariaLive: 'polite',
    items: [],
    minimumConflict: null,
    highlightedNodeIds: [],
    highlightedEdgeIds: [],
    highlightedUnresolvedRelationIds: [],
    accessibleText: '正在检查。完整结论将在全部检查完成后显示。',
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
  // 画布布局(ELK)是异步的;门禁并发负载下放宽等待超时。
  return screen.findByRole('application', {
    name: '本地配置内容与依赖关系',
  }, { timeout: 15_000 });
}

describe('LocalPreviewGraph', () => {
  it('shows an accessible update marker beside an installed package version', async () => {
    await renderGraph({ graph: graphFixture([{
      ...node('package:dlc:daoyuan.feature', 'package'),
      availableUpdateVersion: '1.0.1',
    }]) });
    expect(screen.getByRole('img', { name: '可更新至 v1.0.1' })).toBeVisible();
    expect(screen.getByText('v1.0.0')).toBeVisible();
  });

  it('keeps the graph read-only while preserving keyboard focus and selection', async () => {
    const onSelectedNodeIdChange = vi.fn();
    await renderGraph({ onSelectedNodeIdChange });

    const props = mocks.latestProps;
    expect(props).not.toBeNull();
    expect(props).toMatchObject({
      nodesDraggable: false,
      nodesConnectable: false,
      nodesFocusable: true,
      edgesFocusable: true,
      edgesReconnectable: false,
      elementsSelectable: true,
      deleteKeyCode: null,
      multiSelectionKeyCode: null,
    });
    expect(props?.ariaLabelConfig['controls.zoomIn.ariaLabel'])
      .toBe('放大依赖关系视图');
    expect(screen.getByTestId('flow-controls')).toHaveAttribute('data-show-interactive', 'false');
    expect(screen.getByRole('button', { name: '定位选中内容或依赖关系' }))
      .toBeDisabled();

    const graphNode = screen.getByRole('button', {
      name: '道源核心，运行已启用，已激活',
    });
    graphNode.focus();
    expect(graphNode).toHaveFocus();
    fireEvent.keyDown(graphNode, { key: 'Enter' });
    expect(onSelectedNodeIdChange).toHaveBeenCalledWith('component:daoyuan.core');

    const focusButton = screen.getByRole('button', {
      name: '定位选中内容或依赖关系',
    });
    expect(focusButton).toBeEnabled();
    fireEvent.click(focusButton);
    expect(mocks.fitView).toHaveBeenCalledWith(expect.objectContaining({
      nodes: [{ id: 'component:daoyuan.core' }],
      duration: 0,
    }));
  });

  it('renders no permanent edge text labels on the canvas', async () => {
    const canvas = await renderGraph();

    // 边仍可聚焦选择并有可访问名称,但画布上不再有常驻「依赖关系」文字标签。
    expect(within(canvas).getByRole('button', {
      name: '冲突：道源核心与功能包；存在冲突',
    })).toBeInTheDocument();
    expect(within(canvas).queryByText('依赖关系')).not.toBeInTheDocument();
    expect(within(canvas).getByText('图例')).toBeInTheDocument();
    expect(within(canvas).getByText('依赖')).toBeInTheDocument();
    expect(within(canvas).getByText('冲突')).toBeInTheDocument();
    expect(within(canvas).getByText('警告')).toBeInTheDocument();
    expect(within(canvas).getByText('需要留意')).toBeInTheDocument();
    expect(within(canvas).queryByText('依赖(箭头指向被依赖方)'))
      .not.toBeInTheDocument();
    expect(within(canvas).queryByText('需要注意的关系'))
      .not.toBeInTheDocument();
  });

  it('lets users exit either actionable conflict endpoint without selecting it', async () => {
    const onConflictAction = vi.fn(async () => true);
    const onSelectedNodeIdChange = vi.fn();
    const component = {
      ...node('component:daoyuan.statusbar', 'component'),
      title: 'MVU 状态栏',
      required: false,
      canChangeMembership: true,
      attention: 'conflict' as const,
      blocked: true,
    };
    const extension = {
      ...node('package:mod:publisher.custom-statusbar', 'package'),
      packageType: 'mod' as const,
      title: '自定义 MVU 状态栏',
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

    fireEvent.click(screen.getByRole('button', { name: '停用 MVU 状态栏' }));
    await waitFor(() => expect(onConflictAction).toHaveBeenCalledWith({
      kind: 'deactivate-component',
      componentId: 'daoyuan.statusbar',
    }));
    expect(onSelectedNodeIdChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', {
      name: '移除 自定义 MVU 状态栏',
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
      title: '正常扩展',
      canChangeMembership: true,
    };

    await renderGraph({
      graph: graphFixture([immutableConflict, removableButHealthy]),
      onConflictAction,
    });

    expect(screen.queryByRole('button', { name: '停用 道源核心' }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '移除 正常扩展' }))
      .not.toBeInTheDocument();
  });

  it('serializes conflict exits and labels a proposed-only package as cancellation', async () => {
    let finishAction!: (applied: boolean) => void;
    const onConflictAction = vi.fn(() => new Promise<boolean>((resolve) => {
      finishAction = resolve;
    }));
    const component = {
      ...node('component:daoyuan.statusbar', 'component'),
      title: 'MVU 状态栏',
      required: false,
      canChangeMembership: true,
      attention: 'conflict' as const,
      blocked: true,
    };
    const pendingExtension = {
      ...node('package:mod:publisher.pending-statusbar', 'package'),
      packageType: 'mod' as const,
      title: '候选状态栏',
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

    const cancel = screen.getByRole('button', { name: '取消安装 候选状态栏' });
    fireEvent.click(cancel);
    await waitFor(() => expect(onConflictAction).toHaveBeenCalledWith({
      kind: 'cancel-package-install',
      packageId: 'mod:publisher.pending-statusbar',
    }));
    expect(cancel).toBeDisabled();
    expect(cancel).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: '停用 MVU 状态栏' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: '停用 MVU 状态栏' }));
    expect(onConflictAction).toHaveBeenCalledTimes(1);

    finishAction(true);
    await waitFor(() => expect(cancel).toBeEnabled());
  });

  it('keeps dependency-chain guidance beside the legend title on demand', async () => {
    const canvas = await renderGraph();

    expect(within(canvas).queryByText(/相关内容与依赖关系/))
      .not.toBeInTheDocument();

    fireEvent.click(within(canvas).getByRole('button', {
      name: '查看依赖关系图例说明',
    }));

    expect(await screen.findByText(/相关内容与依赖关系/)).toBeInTheDocument();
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
    await screen.findByRole('application', { name: '本地配置内容与依赖关系' }, {
      timeout: 15_000,
    });

    expect(requestFrame).not.toHaveBeenCalled();
    expect(mocks.fitView).not.toHaveBeenCalled();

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
    expect(mocks.latestProps).not.toHaveProperty('fitView');

    const initialFrame = frames.entries().next().value;
    expect(initialFrame).toBeDefined();
    act(() => {
      frames.delete(initialFrame![0]);
      initialFrame![1](16);
    });
    expect(mocks.fitView).toHaveBeenCalledTimes(1);

    rerender(
      <LocalPreviewGraph
        graph={graphFixture([
          ...initialGraph.nodes,
          {
            ...node('package:mod:daoyuan.extra', 'package'),
            packageType: 'mod',
            title: '额外功能包',
          },
        ])}
        overlay={checkingOverlay()}
      />,
    );

    await waitFor(() => expect(requestFrame).toHaveBeenCalledTimes(2));
    expect(mocks.fitView).toHaveBeenCalledTimes(1);

    const structureFrame = frames.entries().next().value;
    expect(structureFrame).toBeDefined();
    act(() => {
      frames.delete(structureFrame![0]);
      structureFrame![1](32);
    });
    expect(mocks.fitView).toHaveBeenCalledTimes(2);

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
    expect(mocks.fitView).toHaveBeenCalledTimes(2);

  });

  it('reveals edge details on demand through a hover tooltip', async () => {
    const canvas = await renderGraph();

    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();

    fireEvent.mouseEnter(within(canvas).getByRole('button', {
      name: '冲突：道源核心与功能包；存在冲突',
    }));

    const tooltip = screen.getByRole('tooltip');
    expect(tooltip).toHaveTextContent('道源核心 → 功能包');
    expect(tooltip).toHaveTextContent('存在冲突');
    expect(tooltip).toHaveTextContent('^1.0.0');

    fireEvent.mouseLeave(within(canvas).getByRole('button', {
      name: '冲突：道源核心与功能包；存在冲突',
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
            title: '基础正则',
            version: '5.3.0',
            action: 'activate',
            actionable: true,
            accessibleText: '基础正则，版本 5.3.0，未激活，可以激活',
          },
          {
            nodeId: 'component:daoyuan.regex.workshop_character_injection',
            ownerId: 'daoyuan.regex.workshop_character_injection',
            title: 'Workshop 角色池注入',
            version: '5.3.0',
            action: 'switch-role-pool',
            actionable: true,
            accessibleText: 'Workshop 角色池注入，版本 5.3.0，其他方案，可以切换',
          },
        ] as readonly LocalPreviewGraphComponentChoiceV1[])}
        selectComponent={selectComponent}
        overlay={checkingOverlay()}
      />,
    );

    const inactiveRegion = screen.getByRole('group', { name: '未激活组件' });
    const rolePoolRegion = screen.getByRole('group', { name: '其他方案' });
    expect(inactiveRegion).not.toHaveAttribute('open');
    expect(rolePoolRegion).not.toHaveAttribute('open');
    expect(screen.getByText('2 项内容')).toBeInTheDocument();
    await screen.findByRole('application', {
      name: '本地配置内容与依赖关系',
    }, { timeout: 15_000 });
    expect(screen.getByRole('button', {
      name: '功能包，运行已启用，已安装',
    })).toBeInTheDocument();

    fireEvent.click(within(inactiveRegion).getByText('未激活组件'));
    fireEvent.click(within(rolePoolRegion).getByText('其他方案'));

    expect(inactiveRegion).toHaveAttribute('open');
    expect(rolePoolRegion).toHaveAttribute('open');
    await act(async () => {
      fireEvent.click(within(inactiveRegion).getByRole('button', {
        name: '激活 基础正则',
      }));
    });
    await waitFor(() => expect(selectComponent).toHaveBeenCalledWith(
      'daoyuan.regex.foundation',
    ));
    await waitFor(() => expect(within(rolePoolRegion).getByRole('button', {
      name: '切换到 Workshop 角色池注入',
    })).toBeEnabled());
    await act(async () => {
      fireEvent.click(within(rolePoolRegion).getByRole('button', {
        name: '切换到 Workshop 角色池注入',
      }));
    });
    expect(selectComponent).toHaveBeenCalledWith(
      'daoyuan.regex.workshop_character_injection',
    );
  });

  it('announces pending and unavailable component activation states', () => {
    const selectComponent = vi.fn(() => new Promise<boolean>(() => undefined));
    const view = render(
      <LocalPreviewGraph
        graph={graphFixture(undefined, [
          {
            nodeId: 'component:daoyuan.worldbook.encounter',
            ownerId: 'daoyuan.worldbook.encounter',
            title: '仙界动态相遇',
            version: '5.3.0',
            action: 'activate',
            actionable: true,
            accessibleText: '仙界动态相遇，版本 5.3.0，未激活，可以激活',
          },
          {
            nodeId: 'component:daoyuan.worldbook.unsafe',
            ownerId: 'daoyuan.worldbook.unsafe',
            title: '待确认组件',
            version: '5.3.0',
            action: 'activate',
            actionable: false,
            accessibleText: '待确认组件，版本 5.3.0，未激活，当前无法激活',
          },
        ])}
        selectComponent={selectComponent}
        overlay={checkingOverlay()}
      />,
    );

    const region = view.getByRole('group', { name: '未激活组件' });
    fireEvent.click(within(region).getByText('未激活组件'));
    fireEvent.click(within(region).getByRole('button', {
      name: '激活 仙界动态相遇',
    }));

    expect(within(region).getByRole('button', {
      name: '正在激活 仙界动态相遇',
    })).toBeDisabled();
    expect(within(region).getByText('当前无法激活')).toBeInTheDocument();
    expect(selectComponent).toHaveBeenCalledWith('daoyuan.worldbook.encounter');
  });

  it('shows the checking state and header stats without color-only meaning', async () => {
    await renderGraph({
      headerStats: [
        { label: '角色卡', value: '已读取' },
        { label: '核心', value: 'v5.2.0' },
      ],
    });

    expect(screen.getByText('正在检查')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('角色卡')).toBeInTheDocument();
    expect(screen.getByText('v5.2.0')).toBeInTheDocument();
  });

  it('renders an explicit empty state instead of an empty canvas', () => {
    render(<LocalPreviewGraph graph={graphFixture([])} overlay={checkingOverlay()} />);

    expect(screen.queryByRole('application', { name: '本地配置内容与依赖关系' }))
      .not.toBeInTheDocument();
    expect(screen.getByText('暂无有效依赖')).toBeInTheDocument();
    expect(screen.getByText(/没有已激活的组件或已安装的扩展/)).toBeInTheDocument();
  });
});
