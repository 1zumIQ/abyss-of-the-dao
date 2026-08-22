/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { NodeProps } from '@xyflow/react';
import { describe, expect, it, vi } from 'vitest';

import type { LocalPreviewGraphNodeViewModelV2 } from '@/modules/local-preview/ui/view-model';

import type { LocalPreviewFlowNodeV1 } from './local-preview-graph-layout';

vi.mock('@xyflow/react', () => ({
  Handle: () => null,
  Position: { Left: 'left', Right: 'right' },
}));

import { LocalPreviewGraphNode } from './LocalPreviewGraphNode';

const viewModel: LocalPreviewGraphNodeViewModelV2 = {
  nodeId: 'component:daoyuan.core',
  kind: 'component',
  ownerId: 'daoyuan.core',
  packageType: null,
  title: '道源核心',
  required: true,
  membership: { actual: true, proposed: true },
  versions: { actual: '5.2.0', proposed: '5.2.0' },
  runtimeStatus: { actual: 'enabled', proposed: 'mixed' },
  availability: { actual: null, proposed: null },
  change: 'settings-changed',
  changedEntryCount: 3,
  hardPinned: false,
  hardExcluded: false,
  provenance: null,
  attention: 'warning',
  blocked: false,
  diagnosticCodes: [],
  statusTokens: ['actual', 'proposed'],
  statusLabels: ['部分条目启用', '已安装', '关系待确认'],
  accessibleText: '道源核心，部分条目启用，已安装，关系待确认',
};

describe('LocalPreviewGraphNode', () => {
  it('uses a state point and keeps attention pills beside metadata', () => {
    render(LocalPreviewGraphNode({
      data: { viewModel, highlighted: false },
      selected: false,
    } as unknown as NodeProps<LocalPreviewFlowNodeV1>));

    const statuses = screen.getByRole('list', { name: '节点状态' });

    expect(screen.getByRole('img', { name: '部分条目启用' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '道源核心' })).toBeInTheDocument();
    expect(statuses).toHaveTextContent('关系待确认');
    expect(statuses).toHaveTextContent('已安装');
    expect(statuses).not.toHaveTextContent('部分条目启用');
    expect(statuses).not.toHaveTextContent('+1');
    expect(screen.getByText('3 个条目变化')).toBeInTheDocument();
  });

  it('reports runtime shutdown without turning it into uninstallation', () => {
    render(LocalPreviewGraphNode({
      data: {
        viewModel: {
          ...viewModel,
          runtimeStatus: { actual: 'enabled', proposed: 'disabled' },
          statusLabels: ['运行已停用', '已安装', '关系待确认'],
        },
        highlighted: false,
      },
      selected: false,
    } as unknown as NodeProps<LocalPreviewFlowNodeV1>));

    expect(screen.getByRole('img', { name: '运行已停用' })).toBeInTheDocument();
    expect(screen.getByText('已安装')).toBeInTheDocument();
    expect(screen.queryByText('将卸载')).not.toBeInTheDocument();
    expect(screen.getByText('关系待确认')).toBeInTheDocument();
  });

  it('shows an installation candidate as pending install', () => {
    render(LocalPreviewGraphNode({
      data: {
        viewModel: {
          ...viewModel,
          membership: { actual: false, proposed: true },
          versions: { actual: null, proposed: '5.2.0' },
          runtimeStatus: { actual: null, proposed: 'disabled' },
          change: 'added',
          statusLabels: ['准备安装', '运行已停用'],
        },
        highlighted: false,
      },
      selected: false,
    } as unknown as NodeProps<LocalPreviewFlowNodeV1>));

    expect(screen.getByRole('heading', { name: '道源核心' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '准备安装' })).toBeInTheDocument();
    expect(screen.getByText('运行已停用')).toBeInTheDocument();
  });
});
