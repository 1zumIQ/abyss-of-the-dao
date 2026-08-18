/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { NodeProps } from '@xyflow/react';
import { describe, expect, it, vi } from 'vitest';

import type { LocalPreviewGraphNodeViewModelV1 } from '@/modules/local-preview/ui/view-model';

import type { LocalPreviewFlowNodeV1 } from './local-preview-graph-layout';

vi.mock('@xyflow/react', () => ({
  Handle: () => null,
  Position: { Left: 'left', Right: 'right' },
}));

import { LocalPreviewGraphNode } from './LocalPreviewGraphNode';

const viewModel: LocalPreviewGraphNodeViewModelV1 = {
  nodeId: 'component:daoyuan.core',
  kind: 'component',
  ownerId: 'daoyuan.core',
  packageType: null,
  title: '道源核心',
  required: true,
  membership: { actual: true, proposed: true },
  versions: { actual: '5.2.0', proposed: '5.2.0' },
  enabled: { actual: true, proposed: true },
  activity: { actual: 'active', proposed: 'active' },
  availability: { actual: null, proposed: null },
  change: 'settings-changed',
  applicationEffect: 'none',
  changedEntryCount: 3,
  hardPinned: false,
  hardExcluded: false,
  provenance: null,
  attention: 'warning',
  blocked: false,
  diagnosticCodes: [],
  statusTokens: ['actual', 'proposed'],
  statusLabels: ['组件已启用', '关系待确认'],
  accessibleText: '道源核心，组件已启用，关系待确认',
};

describe('LocalPreviewGraphNode', () => {
  it('uses a state point and keeps attention pills beside metadata', () => {
    render(LocalPreviewGraphNode({
      data: { viewModel, highlighted: false },
      selected: false,
    } as unknown as NodeProps<LocalPreviewFlowNodeV1>));

    const statuses = screen.getByRole('list', { name: '节点状态' });

    expect(screen.getByRole('img', { name: '已启用' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '道源核心' })).toBeInTheDocument();
    expect(statuses).toHaveTextContent('关系待确认');
    expect(statuses).not.toHaveTextContent('组件已启用');
    expect(statuses).not.toHaveTextContent('+1');
    expect(screen.getByText('3 个条目变化')).toBeInTheDocument();
  });

  it('uses a red state point instead of the pending-disable copy', () => {
    render(LocalPreviewGraphNode({
      data: {
        viewModel: {
          ...viewModel,
          enabled: { actual: true, proposed: false },
          activity: { actual: 'active', proposed: 'inactive' },
          statusLabels: ['停用', '关系待确认'],
        },
        highlighted: false,
      },
      selected: false,
    } as unknown as NodeProps<LocalPreviewFlowNodeV1>));

    expect(screen.getByRole('img', { name: '停用' })).toBeInTheDocument();
    expect(screen.queryByText('将停用')).not.toBeInTheDocument();
    expect(screen.getByText('关系待确认')).toBeInTheDocument();
  });

  it('keeps an all-disabled draft visible with its post-apply effect', () => {
    render(LocalPreviewGraphNode({
      data: {
        viewModel: {
          ...viewModel,
          applicationEffect: 'remove',
        },
        highlighted: false,
      },
      selected: false,
    } as unknown as NodeProps<LocalPreviewFlowNodeV1>));

    expect(screen.getByRole('heading', { name: '道源核心' })).toBeInTheDocument();
    expect(screen.getByText('应用后移除')).toBeInTheDocument();
  });
});
