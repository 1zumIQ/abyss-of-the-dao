// @vitest-environment node

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { firstInsertConflict, orderSpansByAbsoluteOffset } from './dom-diff';
import { rangesOverlap, type CommittedTermSpan } from './incremental-core';
import type { NormalizedTextSnapshot } from './normalized-text-snapshot';

function snapshotWithRuns(runs: readonly { id: string; start: number; length: number }[]): NormalizedTextSnapshot {
  return {
    aggregateText: '',
    segments: [],
    matchableRuns: runs.map((run) => ({
      id: run.id,
      start: run.start,
      end: run.start + run.length,
      text: 'x'.repeat(run.length),
      segmentIndexes: [],
    })),
    versionToken: 'v',
  };
}

function span(runId: string, start: number, end: number): CommittedTermSpan {
  return { runId, start, end, text: 'x'.repeat(end - start), recordId: 'lore:x' };
}

/** The pairwise check the sweep replaces: every insert in order against every kept range. */
function pairwiseConflict(
  snapshot: NormalizedTextSnapshot,
  keep: readonly CommittedTermSpan[],
  insert: readonly CommittedTermSpan[],
) {
  const rangeOf = (item: CommittedTermSpan) => {
    const run = snapshot.matchableRuns.find((candidate) => candidate.id === item.runId);
    return run ? { start: run.start + item.start, end: run.start + item.end } : undefined;
  };
  const keepRanges = keep.map(rangeOf);
  for (const item of insert) {
    const range = rangeOf(item);
    if (!range) return 'insert-range-unmapped';
    if (keepRanges.some((kept) => kept && rangesOverlap(kept.start, kept.end, range.start, range.end))) {
      return 'keep-insert-overlap';
    }
  }
  return undefined;
}

describe('firstInsertConflict', () => {
  it('agrees with the pairwise overlap check on ordered kept and inserted spans', () => {
    const snapshot = snapshotWithRuns([
      { id: 'run-0', start: 0, length: 40 },
      { id: 'run-1', start: 40, length: 40 },
    ]);
    const spans = fc.array(fc.record({
      runId: fc.constantFrom('run-0', 'run-1', 'run-missing'),
      start: fc.integer({ min: 0, max: 32 }),
      length: fc.integer({ min: 1, max: 8 }),
    }).map(({ runId, start, length }) => span(runId, start, start + length)), { maxLength: 10 });
    fc.assert(fc.property(spans, spans, (kept, inserted) => {
      const keep = orderSpansByAbsoluteOffset(snapshot, kept);
      const insert = orderSpansByAbsoluteOffset(snapshot, inserted);
      expect(firstInsertConflict(snapshot, keep, insert)).toBe(pairwiseConflict(snapshot, keep, insert));
    }), { numRuns: 200, seed: 20261212 });
  });
});

describe('orderSpansByAbsoluteOffset', () => {
  it('breaks a tie of absolute starts by absolute end across runs', () => {
    const snapshot = snapshotWithRuns([{ id: 'run-1', start: 3, length: 10 }]);
    // Both start at offset 5: the unmapped span counts from 0 and ends at 6,
    // the run-1 span ends at 7.
    const shorter = span('run-missing', 5, 6);
    const longer = span('run-1', 2, 4);

    expect(orderSpansByAbsoluteOffset(snapshot, [longer, shorter])).toEqual([shorter, longer]);
  });
});
