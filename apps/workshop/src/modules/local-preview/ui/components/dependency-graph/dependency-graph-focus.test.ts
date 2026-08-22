import { describe, expect, it } from 'vitest';

import { focusNeighborhood } from './dependency-graph-focus';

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
