/** @vitest-environment jsdom */

import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { LocalPreviewGraphEdgeViewModelV1 } from '@/modules/local-preview/ui/view-model';

import type { DependencyGraphEdgeData } from './dependency-graph-layout';

vi.mock('@xyflow/react', () => ({
  BaseEdge: ({ className }: Readonly<{ className?: string }>) => (
    <path className={className} />
  ),
}));

import { DependencyGraphEdge } from './DependencyGraphEdge';
import { dependencyGraphEdgeTooltip } from './DependencyGraphTooltip';

function edgeViewModel(
  overrides: Partial<LocalPreviewGraphEdgeViewModelV1> = {},
): LocalPreviewGraphEdgeViewModelV1 {
  return {
    edgeId: 'dependency:a->b',
    kind: 'dependency',
    sourceNodeId: 'a',
    targetNodeId: 'b',
    declarations: {
      actual: [{ declaredByNodeId: 'a', targetNodeId: 'b', range: '^1.0.0' }],
      proposed: [{ declaredByNodeId: 'a', targetNodeId: 'b', range: '^1.0.0' }],
    },
    change: 'preserved',
    presence: { actual: 'installed', proposed: 'installed' },
    satisfaction: { actual: 'satisfied', proposed: 'satisfied' },
    verification: 'verified',
    attention: 'none',
    statusLabels: ['依赖关系'],
    accessibleText: 'a 依赖 b',
    ...overrides,
  };
}

function edgeData(
  overrides: Partial<LocalPreviewGraphEdgeViewModelV1> = {},
): DependencyGraphEdgeData {
  return {
    viewModel: edgeViewModel(overrides),
    highlighted: false,
    dimmed: false,
    points: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 40 }, { x: 200, y: 40 }],
    sourceTitle: '甲',
    targetTitle: '乙',
  };
}

function renderEdge(data: DependencyGraphEdgeData) {
  return render(
    <svg>
      <DependencyGraphEdge
        data={data}
        id={data.viewModel.edgeId}
        interactionWidth={16}
        markerEnd={undefined}
        selected={false}
        source=""
        sourcePosition={'right' as never}
        sourceX={0}
        sourceY={0}
        target=""
        targetPosition={'left' as never}
        targetX={200}
        targetY={40}
      />
    </svg>,
  );
}

describe('DependencyGraphEdge', () => {
  it('never renders permanent text on the edge itself', () => {
    const healthy = renderEdge(edgeData());
    expect(healthy.container.textContent).toBe('');

    const conflicted = renderEdge(edgeData({
      edgeId: 'conflict:a<->b',
      kind: 'conflict',
      attention: 'conflict',
      statusLabels: ['存在冲突'],
      satisfaction: { actual: 'absent', proposed: 'conflicting' },
    }));
    expect(conflicted.container.textContent).toBe('');
  });
});

describe('dependencyGraphEdgeTooltip', () => {
  it('describes a healthy dependency with its version range', () => {
    const tooltip = dependencyGraphEdgeTooltip(edgeData());

    expect(tooltip.title).toBe('甲 → 乙');
    expect(tooltip.lines).toEqual(['依赖 ^1.0.0', '已满足']);
  });

  it('surfaces attention labels for relations that need action', () => {
    const tooltip = dependencyGraphEdgeTooltip(edgeData({
      edgeId: 'conflict:a<->b',
      kind: 'conflict',
      attention: 'conflict',
      statusLabels: ['存在冲突'],
      satisfaction: { actual: 'absent', proposed: 'conflicting' },
      change: 'added',
    }));

    expect(tooltip.lines).toEqual(['冲突 ^1.0.0', '存在冲突', '新增关系']);
  });
});
