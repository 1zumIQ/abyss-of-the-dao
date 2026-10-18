/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { EdgeProps } from '@xyflow/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import type { LocalPreviewGraphEdgeViewModelV1 } from '@/modules/local-preview/ui/view-model';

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
  proposedActivity: LocalPreviewGraphEdgeViewModelV1['activity']['proposed'],
  overrides: Partial<LocalPreviewGraphEdgeViewModelV1> = {},
): LocalPreviewGraphEdgeViewModelV1 {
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
    activity: { actual: 'active', proposed: proposedActivity },
    satisfaction: { actual: 'satisfied', proposed: 'satisfied' },
    verification: 'verified',
    attention: 'none',
    statusLabels: [proposedActivity === 'inactive' ? '依赖未生效' : '依赖关系'],
    accessibleText: '依赖：组件 A 与组件 B',
    ...overrides,
  };
}

function props(
  proposedActivity: LocalPreviewGraphEdgeViewModelV1['activity']['proposed'],
  overrides: Partial<LocalPreviewGraphEdgeViewModelV1> = {},
): EdgeProps<LocalPreviewFlowEdgeV1> {
  return {
    id: 'dependency:component:a->component:b',
    data: { viewModel: viewModel(proposedActivity, overrides), highlighted: false },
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
  it('replaces an inactive relation line and label with a red X mark', () => {
    const { container } = render(<LocalPreviewGraphEdge {...props('inactive')} />);

    expect(screen.getByTestId('base-edge')).not.toHaveAttribute('data-marker-end');
    expect(screen.queryByText('依赖未生效')).not.toBeInTheDocument();
    expect(container.querySelector('svg[viewBox="0 0 20 20"]')).toBeInTheDocument();
  });

  it('keeps the labeled line for an active relation', () => {
    const { container } = render(<LocalPreviewGraphEdge {...props('active')} />);

    expect(screen.getByTestId('base-edge')).toHaveAttribute('data-marker-end', 'url(#arrow)');
    expect(screen.getByText('依赖关系')).toBeInTheDocument();
    expect(container.querySelector('svg[viewBox="0 0 20 20"]')).not.toBeInTheDocument();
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
