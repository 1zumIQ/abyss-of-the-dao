import fc from 'fast-check';
import { expect, it } from 'vitest';
import { createKnownDependencyGraph, findDependencyCycle } from './dependency-graph';

it('reports a simple directed cycle in a branching strongly connected component', () => {
  const nodes: Parameters<typeof createKnownDependencyGraph>[0] = [
    { id: 'A', dependencies: { B: '*', C: '*' } },
    { id: 'B', dependencies: { A: '*' } },
    { id: 'C', dependencies: { A: '*' } },
  ];
  const graph = createKnownDependencyGraph(nodes);
  const cycle = findDependencyCycle(graph)!;
  expect(cycle.at(-1)).toBe(cycle[0]);
  expect(new Set(cycle).size).toBe(cycle.length - 1);
  expect(cycle.slice(1).every((node, i) => graph.hasEdge(cycle[i], node))).toBe(true);
  expect(findDependencyCycle(createKnownDependencyGraph([...nodes].reverse()))).toEqual(cycle);
});

it('always returns a closed simple directed cycle whose adjacent pairs are real edges', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 2, max: 7 }),
      fc.array(fc.tuple(fc.nat(6), fc.nat(6)), { maxLength: 18 }),
      (nodeCount, rawEdges) => {
        const ids = Array.from({ length: nodeCount }, (_, i) => `node.${i}`);
        const depsByIdx = Array.from({ length: nodeCount }, () => ({} as Record<string, string>));
        for (const [uRaw, vRaw] of rawEdges) {
          const u = uRaw % nodeCount;
          const v = vRaw % nodeCount;
          if (u !== v) depsByIdx[u]![ids[v]!] = '^1.0.0';
        }
        const graph = createKnownDependencyGraph(
          ids.map((id, i) => ({ id, dependencies: depsByIdx[i]! })),
        );
        const cycle = findDependencyCycle(graph);
        if (cycle === null) return;

        expect(cycle.length).toBeGreaterThanOrEqual(3);
        expect(cycle[0]).toBe(cycle[cycle.length - 1]);
        const interior = cycle.slice(0, -1);
        expect(new Set(interior).size).toBe(interior.length);
        for (let i = 0; i < cycle.length - 1; i += 1) {
          expect(graph.hasEdge(cycle[i]!, cycle[i + 1]!)).toBe(true);
        }
      },
    ),
    { numRuns: 200, seed: 20261243 },
  );
});
