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
  changedEntryCount: 3,
  hardPinned: false,
  hardExcluded: false,
  provenance: null,
  attention: 'warning',
  blocked: false,
  diagnosticCodes: [],
  statusTokens: ['actual', 'proposed'],
  statusLabels: ['组件已启用', '需要确认'],
  accessibleText: '道源核心，组件已启用，需要确认',
};

describe('LocalPreviewGraphNode', () => {
  it('keeps status pills beside metadata instead of giving them a separate row', () => {
    render(LocalPreviewGraphNode({
      data: { viewModel, highlighted: false },
      selected: false,
    } as NodeProps<LocalPreviewFlowNodeV1>));

    const statuses = screen.getByRole('list', { name: '节点状态' });
    const heading = screen.getByRole('heading', { name: '道源核心' });

    expect(statuses.parentElement).toHaveTextContent('组件v5.2.0组件已启用+1');
    expect(heading.parentElement).toHaveTextContent('道源核心3 个条目变化');
  });
});
