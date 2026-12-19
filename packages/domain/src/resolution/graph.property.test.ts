import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  analyzeSelectedDependencyGraph,
  compareBinaryText,
  type SelectedResolutionNode,
} from './graph';

const UTF8 = new TextEncoder();

function referenceUtf8Compare(left: string, right: string): number {
  const a = UTF8.encode(left);
  const b = UTF8.encode(right);
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    if (a[i] !== b[i]) return a[i]! - b[i]!;
  }
  return a.length - b.length;
}

describe('resolution graph ordering invariants', () => {
  it('matches TextEncoder UTF-8 byte order across ASCII, CJK, astral, and lone surrogates', () => {
    const weirdStringArb = fc
      .array(
        fc.oneof(
          fc.constantFrom('a', 'Z', '0', '道', '渊', '\uE000', '\uFFFF', '\u{10000}', '😀', '\uD800', '\uDC00'),
          fc.string({ maxLength: 6 }),
        ),
        { maxLength: 8 },
      )
      .map((parts) => parts.join(''));

    fc.assert(
      fc.property(weirdStringArb, weirdStringArb, (left, right) => {
        expect(Math.sign(compareBinaryText(left, right))).toBe(
          Math.sign(referenceUtf8Compare(left, right)),
        );
      }),
      { numRuns: 300, seed: 20261241 },
    );
  });

  it('orders every prerequisite before its dependent regardless of input node order', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 14 }),
        fc.array(fc.tuple(fc.nat(13), fc.nat(13)), { maxLength: 24 }),
        fc.nat(99),
        (nodeCount, rawEdges, rotSeed) => {
          const ids = ['daoyuan.core', ...Array.from({ length: nodeCount - 1 }, (_, i) => `pkg.${i}`)];
          const depsByIdx = Array.from({ length: nodeCount }, () => [] as { targetId: string; range: string }[]);
          for (const [index, [uRaw, vRaw]] of rawEdges.entries()) {
            const hi = Math.max(uRaw % nodeCount, vRaw % nodeCount);
            const lo = Math.min(uRaw % nodeCount, vRaw % nodeCount);
            if (hi > lo) {
              // Repeated pairs add further constraints on the same target.
              depsByIdx[hi]!.push({ targetId: ids[lo]!, range: `>=1.0.${index}` });
            }
          }
          const nodes: SelectedResolutionNode[] = ids.map((id, i) => ({
            id,
            kind: i === 0 ? 'core' : i % 2 === 1 ? 'dlc' : 'mod',
            version: '1.0.0',
            dependencies: depsByIdx[i]!,
            conflicts: [],
          }));
          const rotated = [
            ...nodes.slice(rotSeed % nodes.length),
            ...nodes.slice(0, rotSeed % nodes.length),
          ].reverse().map((node) => ({ ...node, dependencies: [...node.dependencies].reverse() }));

          const analysisA = analyzeSelectedDependencyGraph(nodes);
          const analysisB = analyzeSelectedDependencyGraph(rotated);

          expect(analysisA.cycles).toEqual([]);
          expect(analysisA.loadOrder).toEqual(analysisB.loadOrder);

          const position = new Map(analysisA.loadOrder!.map((id, idx) => [id, idx]));
          expect(position.size).toBe(nodeCount);
          for (const node of nodes) {
            for (const { targetId } of node.dependencies) {
              expect(position.get(targetId)!).toBeLessThan(position.get(node.id)!);
            }
          }
        },
      ),
      { numRuns: 150, seed: 20261242 },
    );
  });
});
