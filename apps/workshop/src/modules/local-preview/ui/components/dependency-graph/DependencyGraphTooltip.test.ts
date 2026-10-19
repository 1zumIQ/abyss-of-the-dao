import { describe, expect, it } from 'vitest';
import { translate } from '@daoyuan/i18n/core';

import type { LocalPreviewGraphEdgeViewModelV1 } from '@/modules/local-preview/ui/view-model';

import { localPreviewGraphMessages } from '@/modules/local-preview/ui/components/graph-messages';
import type { DependencyGraphEdgeData } from './dependency-graph-layout';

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
    statusLabels: ['dependency'],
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
    sourceLabel: { kind: 'named', name: '甲' },
    targetLabel: { kind: 'named', name: '乙' },
  };
}

describe('dependencyGraphEdgeTooltip', () => {
  it('describes a healthy dependency with its version range', () => {
    const tooltip = dependencyGraphEdgeTooltip(edgeData());

    expect(tooltip.title).toBe('甲 → 乙');
    expect(tooltip.lines).toEqual(["Dependency ^1.0.0", "Satisfied"]);
  });

  it('surfaces attention labels for relations that need action', () => {
    const tooltip = dependencyGraphEdgeTooltip(edgeData({
      edgeId: 'conflict:a<->b',
      kind: 'conflict',
      attention: 'conflict',
      statusLabels: ['conflicting'],
      satisfaction: { actual: 'absent', proposed: 'conflicting' },
      change: 'added',
    }));

    expect(tooltip.lines).toEqual(["Conflict ^1.0.0", "Conflicting", "Added relation"]);
  });

  it('writes relation status labels in the active locale', () => {
    const tooltip = dependencyGraphEdgeTooltip(edgeData({
      attention: 'blocked',
      statusLabels: ['dependency-cycle', 'action-required'],
    }), (key, params) => translate(localPreviewGraphMessages, 'zh', key, params));

    expect(tooltip.lines).toContain('依赖形成循环；需要处理');
  });
});
