/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentType, KeyboardEvent, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphUninstalledComponentV2,
  LocalPreviewGraphNodeViewModelV2,
  LocalPreviewGraphViewModelV2,
} from '@/modules/local-preview/ui/view-model';

import type {
  LocalPreviewFlowEdgeV1,
  LocalPreviewFlowNodeV1,
} from './local-preview-graph-layout';

type NodeChangeHandler = (changes: readonly Readonly<{
  type: 'select';
  id: string;
  selected: boolean;
}>[]) => void;

type CapturedReactFlowProps = Readonly<{
  nodes: readonly LocalPreviewFlowNodeV1[];
  edges: readonly LocalPreviewFlowEdgeV1[];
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
  onInit?: (instance: Readonly<{ fitView: typeof mocks.fitView }>) => void;
  onNodesChange?: NodeChangeHandler;
  children?: ReactNode;
  'aria-label'?: string;
}>;

const mocks = vi.hoisted(() => ({
  latestProps: null as CapturedReactFlowProps | null,
  fitView: vi.fn(() => Promise.resolve(true)),
}));

vi.mock('@xyflow/react', async () => {
  const React = await import('react');

  function ReactFlow(props: CapturedReactFlowProps) {
    mocks.latestProps = props;
    const { onInit } = props;
    React.useEffect(() => {
      onInit?.({ fitView: mocks.fitView });
    }, [onInit]);
    return (
      <div aria-label={props['aria-label']} role="application">
        {props.nodes.map((node) => (
          <button
            aria-label={node.ariaLabel}
            data-node-id={node.id}
            key={node.id}
            onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
              if (event.key === 'Enter') {
                props.onNodesChange?.([{
                  type: 'select',
                  id: node.id,
                  selected: true,
                }]);
              }
            }}
            type="button"
          >
            {node.data.viewModel.title}
            {' '}
            {node.data.viewModel.statusLabels.join(' / ')}
          </button>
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
    EdgeLabelRenderer: ({ children }: Readonly<{ children?: ReactNode }>) => children,
    Handle: () => null,
    MarkerType: { ArrowClosed: 'arrowclosed' },
    Position: { Left: 'left', Right: 'right' },
    ReactFlow,
    ReactFlowProvider: ({ children }: Readonly<{ children?: ReactNode }>) => children,
    getSmoothStepPath: () => ['M 0 0 L 1 1', 0, 0, 0, 0],
  };
});

import { LocalPreviewGraph } from './LocalPreviewGraph';

function node(
  nodeId: string,
  kind: 'component' | 'package',
): LocalPreviewGraphNodeViewModelV2 {
  return {
    nodeId,
    kind,
    ownerId: nodeId.split(':').slice(1).join(':'),
    packageType: kind === 'package' ? 'dlc' : null,
    title: kind === 'component' ? '道源核心' : '功能包',
    required: kind === 'component',
    membership: { actual: true, proposed: true },
    versions: { actual: '1.0.0', proposed: '1.0.0' },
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
    statusLabels: ['运行已启用', '已安装'],
    accessibleText: `${kind === 'component' ? '道源核心' : '功能包'}，运行已启用，已安装`,
  };
}

function graphFixture(
  nodesOverride?: readonly LocalPreviewGraphNodeViewModelV2[],
  uninstalledComponents: readonly LocalPreviewGraphUninstalledComponentV2[] = [],
): LocalPreviewGraphViewModelV2 {
  const nodes = nodesOverride ?? [
    node('component:daoyuan.core', 'component'),
    node('package:dlc:daoyuan.feature', 'package'),
  ];
  const edges = nodes.length < 2 ? [] : [{
    edgeId: 'conflict:component:daoyuan.core<->package:dlc:daoyuan.feature',
    kind: 'conflict' as const,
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
    change: 'added' as const,
    presence: { actual: 'absent' as const, proposed: 'installed' as const },
    satisfaction: { actual: 'absent' as const, proposed: 'conflicting' as const },
    verification: 'verified' as const,
    attention: 'conflict' as const,
    statusLabels: ['存在冲突'],
    accessibleText: '冲突：道源核心与功能包；存在冲突',
  }];
  return {
    nodes,
    edges,
    unresolvedRelations: [],
    uninstalledComponents,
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

describe('LocalPreviewGraph', () => {
  it('keeps the graph read-only while preserving keyboard focus and selection', () => {
    const onSelectedNodeIdChange = vi.fn();
    render(
      <LocalPreviewGraph
        graph={graphFixture()}
        onSelectedNodeIdChange={onSelectedNodeIdChange}
        overlay={checkingOverlay()}
      />,
    );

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
    expect(props?.ariaLabelConfig['controls.zoomIn.ariaLabel']).toBe('放大依赖图');
    expect(screen.getByTestId('flow-controls')).toHaveAttribute('data-show-interactive', 'false');
    expect(screen.getByRole('button', { name: '定位选中项' }))
      .toBeDisabled();

    const graphNode = screen.getByRole('button', {
      name: '道源核心，运行已启用，已安装',
    });
    graphNode.focus();
    expect(graphNode).toHaveFocus();
    fireEvent.keyDown(graphNode, { key: 'Enter' });
    expect(onSelectedNodeIdChange).toHaveBeenCalledWith('component:daoyuan.core');

    const focusButton = screen.getByRole('button', { name: '定位选中项' });
    expect(focusButton).toBeEnabled();
    fireEvent.click(focusButton);
    expect(mocks.fitView).toHaveBeenCalledWith(expect.objectContaining({
      nodes: [{ id: 'component:daoyuan.core' }],
      duration: 0,
    }));
  });

  it('shows readable labels and the checking state without color-only meaning', () => {
    render(
      <LocalPreviewGraph
        graph={graphFixture()}
        headerStats={[
          { label: '角色卡', value: '已读取' },
          { label: '核心', value: 'v5.2.0' },
        ]}
        overlay={checkingOverlay()}
      />,
    );

    expect(screen.getByText('正在检查')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByRole('button', { name: '道源核心，运行已启用，已安装' }))
      .toHaveTextContent('道源核心 运行已启用 / 已安装');
    expect(screen.getByRole('button', { name: '功能包，运行已启用，已安装' }))
      .toHaveTextContent('功能包 运行已启用 / 已安装');
  });

  it('keeps uninstalled candidates outside graph counts and installs applicable peers', () => {
    const installComponent = vi.fn(() => new Promise<boolean>(() => undefined));
    render(
      <LocalPreviewGraph
        graph={graphFixture(undefined, [{
          nodeId: 'component:daoyuan.regex.workshop_character_injection',
          ownerId: 'daoyuan.regex.workshop_character_injection',
          title: 'Workshop 角色池注入',
          version: '5.3.0',
          installable: true,
          accessibleText: 'Workshop 角色池注入，版本 5.3.0，未安装，可以安装',
        }])}
        installComponent={installComponent}
        overlay={checkingOverlay()}
      />,
    );

    const region = screen.getByRole('group', { name: '未安装组件' });
    expect(region).not.toHaveAttribute('open');
    expect(screen.getByText('2 项内容')).toBeInTheDocument();

    fireEvent.click(within(region).getByText('未安装组件'));

    expect(region).toHaveAttribute('open');
    expect(within(region).getByText('Workshop 角色池注入')).toBeInTheDocument();
    expect(within(region).getByText('v5.3.0')).toBeInTheDocument();
    fireEvent.click(within(region).getByRole('button', {
      name: '安装 Workshop 角色池注入',
    }));
    expect(installComponent).toHaveBeenCalledWith(
      'daoyuan.regex.workshop_character_injection',
    );
  });

  it('renders an explicit empty state instead of an empty canvas', () => {
    render(<LocalPreviewGraph graph={graphFixture([])} overlay={checkingOverlay()} />);

    expect(screen.queryByRole('application', { name: '本地配置依赖图' }))
      .not.toBeInTheDocument();
    expect(screen.getByText('暂无有效依赖')).toBeInTheDocument();
    expect(screen.getByText(/没有已安装的依赖内容/)).toBeInTheDocument();
  });
});
