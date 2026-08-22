import { describe, expect, it } from 'vitest';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
} from '@/modules/local-preview/ui/view-model';

import {
  focusNeighborhood,
  overlayHighlightReferences,
} from './dependency-graph-focus';
import { dependencyGraphViewFixture } from './dependency-graph-test-fixtures';

const edges = [
  { id: 'dependency:a->core', source: 'a', target: 'core' },
  { id: 'dependency:b->core', source: 'b', target: 'core' },
  { id: 'dependency:core->lib', source: 'core', target: 'lib' },
  { id: 'dependency:x->y', source: 'x', target: 'y' },
] as const;

describe('focusNeighborhood', () => {
  it('collects both inbound and outbound edges for a shared dependency', () => {
    const focus = focusNeighborhood({ kind: 'node', id: 'core' }, edges);

    expect([...focus.edgeIds].sort()).toEqual([
      'dependency:a->core',
      'dependency:b->core',
      'dependency:core->lib',
    ]);
    expect([...focus.nodeIds].sort()).toEqual(['a', 'b', 'core', 'lib']);
  });

  it('narrows an edge focus to its endpoints', () => {
    const focus = focusNeighborhood({ kind: 'edge', id: 'dependency:x->y' }, edges);

    expect([...focus.edgeIds]).toEqual(['dependency:x->y']);
    expect([...focus.nodeIds].sort()).toEqual(['x', 'y']);
  });

  it('returns an empty neighborhood for a vanished edge', () => {
    const focus = focusNeighborhood({ kind: 'edge', id: 'dependency:gone' }, edges);

    expect(focus.edgeIds.size).toBe(0);
    expect(focus.nodeIds.size).toBe(0);
  });
});

describe('overlayHighlightReferences', () => {
  function overlayFixture(): LocalPreviewDiagnosticOverlayViewModelV1 {
    return {
      state: 'conflict',
      title: '发现需要处理的冲突',
      description: '只高亮最小冲突关系。',
      ariaLive: 'polite',
      items: [],
      minimumConflict: {
        explicit: true,
        nodeIds: ['package:dlc:daoyuan.alpha', 'component:daoyuan.core'],
        edgeIds: ['dependency:package:dlc:daoyuan.alpha->component:daoyuan.core'],
        unresolvedRelationIds: [],
      },
      highlightedNodeIds: [
        'package:dlc:daoyuan.alpha',
        'package:dlc:daoyuan.beta',
        'component:daoyuan.core',
        'package:dlc:daoyuan.unrelated',
      ],
      highlightedEdgeIds: [
        'dependency:package:dlc:daoyuan.alpha->component:daoyuan.core',
        'dependency:package:dlc:daoyuan.beta->component:daoyuan.core',
      ],
      highlightedUnresolvedRelationIds: [],
      accessibleText: '发现需要处理的冲突。只高亮最小冲突关系。',
    };
  }

  it('limits conflict highlighting to the explicit minimum conflict set', () => {
    const overlay = overlayFixture();
    const highlighted = overlayHighlightReferences(dependencyGraphViewFixture(), overlay);

    expect([...highlighted.nodeIds].sort()).toEqual(
      [...overlay.minimumConflict!.nodeIds].sort(),
    );
    expect([...highlighted.edgeIds]).toEqual(overlay.minimumConflict!.edgeIds);
  });

  it('does not present derived conflict references as an explicit minimum set', () => {
    const overlay = overlayFixture();
    const highlighted = overlayHighlightReferences(dependencyGraphViewFixture(), {
      ...overlay,
      minimumConflict: {
        ...overlay.minimumConflict!,
        explicit: false,
        nodeIds: ['package:dlc:daoyuan.alpha'],
        edgeIds: [],
      },
    });

    expect([...highlighted.nodeIds].sort()).toEqual(
      [...overlay.highlightedNodeIds].sort(),
    );
    expect([...highlighted.edgeIds]).toEqual(overlay.highlightedEdgeIds);
  });

  it('highlights sources of highlighted unresolved relations', () => {
    const overlay = overlayFixture();
    const highlighted = overlayHighlightReferences(dependencyGraphViewFixture(), {
      ...overlay,
      state: 'blocked',
      minimumConflict: null,
      highlightedUnresolvedRelationIds: [
        'dependency:package:dlc:daoyuan.alpha->package:dlc:missing',
      ],
    });

    expect(highlighted.nodeIds.has('package:dlc:daoyuan.alpha')).toBe(true);
    expect(highlighted.nodeIds.has('package:dlc:daoyuan.beta')).toBe(true);
  });
});
