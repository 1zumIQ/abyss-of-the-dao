/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type {
  LocalPreviewGraphViewModelV1,
  LocalPreviewInteractionNodeV1,
} from '@/modules/local-preview/view-model';

import {
  LocalPreviewSelectedNodeInspector,
  type LocalPreviewNodeDetailRequestV1,
} from './LocalPreviewSelectedNodeInspector';

const OWNER_ID = 'dlc:daoyuan.selected_node';
const NODE_ID = `package:${OWNER_ID}`;

function graph(): LocalPreviewGraphViewModelV1 {
  return {
    nodes: [{
      nodeId: NODE_ID,
      kind: 'package',
      ownerId: OWNER_ID,
      packageType: 'dlc',
      componentRole: null,
      label: { kind: 'named', name: '选择详情测试包' },
      required: false,
      canChangeMembership: true,
      membership: { actual: true, proposed: true },
      versions: { actual: '1.2.3', proposed: '1.2.3' },
      availableUpdateVersion: null,
      runtimeStatus: { actual: 'enabled', proposed: 'enabled' },
      availability: { actual: 'available', proposed: 'available' },
      change: 'preserved',
      changedEntryCount: 0,
      hardPinned: false,
      hardExcluded: false,
      provenance: 'actual',
      attention: 'none',
      blocked: false,
      diagnosticCodes: [],
      statusTokens: ['actual', 'proposed'],
      statusLabels: ['installed'],
    }],
    edges: [],
    unresolvedRelations: [],
    componentChoices: [],
    verdict: {
      status: 'no-verdict',
      verdict: null,
      reason: 'resolution-incomplete',
      diagnosticCodes: [],
    },
    summary: {
      nodeCount: 1,
      edgeCount: 0,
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

function node(): LocalPreviewInteractionNodeV1 {
  return {
    nodeId: NODE_ID,
    kind: 'package',
    ownerId: OWNER_ID,
    label: { kind: 'named', name: '选择详情测试包' },
    packageType: 'dlc',
    versions: { installed: '1.2.3', next: '1.2.3' },
    membership: { installed: true, next: true },
    hardPinned: false,
    hardExcluded: false,
    canPinVersion: true,
    canChangeMembership: true,
    required: false,
    runtimeStatus: { installed: 'enabled', next: 'enabled' },
    editable: false,
    canResetSwitchDefaults: false,
    canRestoreAllOriginal: false,
    contentStatus: 'exact',
    notice: null,
    entries: [],
  };
}

const inertProps = {
  applySwitchAction: vi.fn(async () => true),
  applyPackageContentAction: vi.fn(async () => true),
  loadEntryContentDetail: vi.fn(async () => {
    throw new Error('No entry selected');
  }),
  setPackageIntent: vi.fn(async () => true),
};

describe('LocalPreviewSelectedNodeInspector', () => {
  it('offers the graph update through the existing package intent action', async () => {
    const currentGraph = graph();
    const setPackageIntent = vi.fn(async () => true);
    render(
      <LocalPreviewSelectedNodeInspector
        {...inertProps}
        graph={{ ...currentGraph, nodes: currentGraph.nodes.map((item) => ({
          ...item, availableUpdateVersion: '1.2.4',
        })) }}
        loadNodeDetail={async () => node()}
        revision={3}
        selectedNodeId={NODE_ID}
        setPackageIntent={setPackageIntent}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: "Update to v1.2.4" }));
    await waitFor(() => expect(setPackageIntent).toHaveBeenCalledWith(
      OWNER_ID, { operation: 'pin', version: '1.2.4' },
    ));
    expect(await screen.findByRole('status')).toHaveTextContent("Update to");
  });

  it('loads only a selected node and forwards no graph-wide private state', async () => {
    const loadNodeDetail = vi.fn(async () => node());
    const { rerender } = render(
      <LocalPreviewSelectedNodeInspector
        {...inertProps}
        graph={graph()}
        loadNodeDetail={loadNodeDetail}
        revision={3}
        selectedNodeId={null}
      />,
    );

    expect(screen.getByText("Select content in the graph to view details")).toBeInTheDocument();
    expect(loadNodeDetail).not.toHaveBeenCalled();

    rerender(
      <LocalPreviewSelectedNodeInspector
        {...inertProps}
        graph={graph()}
        loadNodeDetail={loadNodeDetail}
        revision={3}
        selectedNodeId={NODE_ID}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent("Loading details");
    await waitFor(() => expect(loadNodeDetail).toHaveBeenCalledWith(
      { nodeKind: 'package', ownerId: OWNER_ID },
      { signal: expect.any(AbortSignal) },
    ));
    expect(await screen.findByRole('heading', { name: '选择详情测试包' }))
      .toBeInTheDocument();
  });

  it('aborts the selected-node request when selection is cleared', async () => {
    const loadNodeDetail = vi.fn((
      _request: LocalPreviewNodeDetailRequestV1,
      _options: { signal: AbortSignal },
    ) => new Promise<LocalPreviewInteractionNodeV1>(() => undefined));
    const { rerender } = render(
      <LocalPreviewSelectedNodeInspector
        {...inertProps}
        graph={graph()}
        loadNodeDetail={loadNodeDetail}
        revision={4}
        selectedNodeId={NODE_ID}
      />,
    );
    await waitFor(() => expect(loadNodeDetail).toHaveBeenCalledOnce());

    rerender(
      <LocalPreviewSelectedNodeInspector
        {...inertProps}
        graph={graph()}
        loadNodeDetail={loadNodeDetail}
        revision={4}
        selectedNodeId={null}
      />,
    );

    expect(loadNodeDetail.mock.calls[0]?.[1].signal.aborted).toBe(true);
  });

  it('keeps the latest selected node when an earlier detail request finishes late', async () => {
    let resolveEarlierDetail!: (node: LocalPreviewInteractionNodeV1) => void;
    const earlierDetail = new Promise<LocalPreviewInteractionNodeV1>((resolve) => {
      resolveEarlierDetail = resolve;
    });
    const nextOwnerId = 'dlc:daoyuan.next_node';
    const nextNodeId = `package:${nextOwnerId}`;
    const nextNode: LocalPreviewInteractionNodeV1 = {
      ...node(),
      nodeId: nextNodeId,
      ownerId: nextOwnerId,
      label: { kind: 'named', name: 'Latest selected package' },
    };
    const currentGraph = graph();
    const nextGraph: LocalPreviewGraphViewModelV1 = {
      ...currentGraph,
      nodes: currentGraph.nodes.map((item) => ({
        ...item,
        nodeId: nextNodeId,
        ownerId: nextOwnerId,
        label: nextNode.label,
      })),
    };
    const loadNodeDetail = vi.fn(({ ownerId }: LocalPreviewNodeDetailRequestV1) => (
      ownerId === OWNER_ID ? earlierDetail : Promise.resolve(nextNode)
    ));
    const { rerender } = render(
      <LocalPreviewSelectedNodeInspector
        {...inertProps}
        graph={currentGraph}
        loadNodeDetail={loadNodeDetail}
        revision={4}
        selectedNodeId={NODE_ID}
      />,
    );

    rerender(
      <LocalPreviewSelectedNodeInspector
        {...inertProps}
        graph={nextGraph}
        loadNodeDetail={loadNodeDetail}
        revision={4}
        selectedNodeId={nextNodeId}
      />,
    );

    expect(await screen.findByRole('heading', { name: 'Latest selected package' }))
      .toBeInTheDocument();
    await act(async () => resolveEarlierDetail(node()));
    expect(screen.getByRole('heading', { name: 'Latest selected package' }))
      .toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '选择详情测试包' }))
      .not.toBeInTheDocument();
  });

  it('waits for a mutation to finish before reloading the selected node', async () => {
    const enabledNode: LocalPreviewInteractionNodeV1 = {
      ...node(),
      editable: true,
    };
    const disabledNode: LocalPreviewInteractionNodeV1 = {
      ...enabledNode,
      runtimeStatus: { installed: 'enabled', next: 'disabled' },
    };
    const loadNodeDetail = vi.fn()
      .mockResolvedValueOnce(enabledNode)
      .mockResolvedValueOnce(disabledNode);
    const { rerender } = render(
      <LocalPreviewSelectedNodeInspector
        {...inertProps}
        graph={graph()}
        loadNodeDetail={loadNodeDetail}
        revision={5}
        selectedNodeId={NODE_ID}
      />,
    );

    const switchControl = await screen.findByRole('switch', {
      name: "选择详情测试包 toggle",
    });
    expect(switchControl).toHaveAttribute('aria-checked', 'true');

    rerender(
      <LocalPreviewSelectedNodeInspector
        {...inertProps}
        checking
        graph={graph()}
        loadNodeDetail={loadNodeDetail}
        revision={6}
        selectedNodeId={NODE_ID}
      />,
    );

    expect(loadNodeDetail).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('switch', { name: "选择详情测试包 toggle" }))
      .toBeDisabled();

    rerender(
      <LocalPreviewSelectedNodeInspector
        {...inertProps}
        graph={graph()}
        loadNodeDetail={loadNodeDetail}
        revision={6}
        selectedNodeId={NODE_ID}
      />,
    );

    await waitFor(() => expect(loadNodeDetail).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole('switch', {
      name: "选择详情测试包 toggle",
    })).toHaveAttribute('aria-checked', 'false'));
    expect(screen.getByRole('switch', { name: "选择详情测试包 toggle" }))
      .toHaveTextContent("All disabled");
  });
});
