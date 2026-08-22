/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { EdgeProps } from '@xyflow/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { LocalPreviewGraphEdgeViewModelV2 } from '@/modules/local-preview/ui/view-model';

import type { LocalPreviewFlowEdgeV1 } from './local-preview-graph-layout';

vi.mock('@xyflow/react', () => ({
  BaseEdge: ({ className, markerEnd }: { className?: string; markerEnd?: string }) => (
    <span className={className} data-marker-end={markerEnd} data-testid="base-edge" />
  ),
  EdgeLabelRenderer: ({ children }: { children: ReactNode }) => children,
  getSmoothStepPath: () => ['M0 0L100 0', 50, 10],
}));

import { LocalPreviewGraphEdge } from './LocalPreviewGraphEdge';

function viewModel(
  proposedPresence: LocalPreviewGraphEdgeViewModelV2['presence']['proposed'],
  overrides: Partial<LocalPreviewGraphEdgeViewModelV2> = {},
): LocalPreviewGraphEdgeViewModelV2 {
  return {
    edgeId: 'dependency:component:a->component:b',
    kind: 'dependency',
    sourceNodeId: 'component:a',
    targetNodeId: 'component:b',
    declarations: {
      actual: [{
        declaredByNodeId: 'component:a',
        targetNodeId: 'component:b',
        range: '^1.0.0',
      }],
      proposed: [{
        declaredByNodeId: 'component:a',
        targetNodeId: 'component:b',
        range: '^1.0.0',
      }],
    },
    change: 'preserved',
    presence: { actual: 'installed', proposed: proposedPresence },
    satisfaction: { actual: 'satisfied', proposed: 'satisfied' },
    verification: 'verified',
    attention: 'none',
    statusLabels: ['依赖关系'],
    accessibleText: '依赖：组件 A 与组件 B',
    ...overrides,
  };
}

function props(
  proposedPresence: LocalPreviewGraphEdgeViewModelV2['presence']['proposed'],
  overrides: Partial<LocalPreviewGraphEdgeViewModelV2> = {},
): EdgeProps<LocalPreviewFlowEdgeV1> {
  return {
    id: 'dependency:component:a->component:b',
    data: { viewModel: viewModel(proposedPresence, overrides), highlighted: false },
    interactionWidth: 24,
    markerEnd: 'url(#arrow)',
    selected: false,
    source: 'component:a',
    sourceX: 0,
    sourceY: 0,
    sourcePosition: 'right',
    target: 'component:b',
    targetX: 100,
    targetY: 0,
    targetPosition: 'left',
  } as EdgeProps<LocalPreviewFlowEdgeV1>;
}

describe('LocalPreviewGraphEdge', () => {
  it('keeps the labeled line for an installed relation', () => {
    const { container } = render(<LocalPreviewGraphEdge {...props('installed')} />);

    expect(screen.getByTestId('base-edge')).toHaveAttribute('data-marker-end', 'url(#arrow)');
    expect(screen.getByText('依赖关系')).toBeInTheDocument();
    expect(container.querySelector('svg')).not.toBeInTheDocument();
  });

  it('prioritizes the reason a relation needs attention over its change label', () => {
    render(<LocalPreviewGraphEdge {...props('unverified', {
      attention: 'warning',
      verification: 'core-unverified',
      statusLabels: ['新增依赖', '角色卡关系待确认'],
    })} />);

    expect(screen.getByText('角色卡关系待确认')).toBeInTheDocument();
    expect(screen.queryByText('新增依赖')).not.toBeInTheDocument();
  });
});
