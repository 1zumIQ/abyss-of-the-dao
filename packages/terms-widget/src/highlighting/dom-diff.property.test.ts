// @vitest-environment node

import { describe, expect, it } from 'vitest';

import { firstInsertConflict, orderSpansByAbsoluteOffset } from './dom-diff';
import { rangesOverlap, type CommittedTermSpan } from './incremental-core';
import type { NormalizedTextSnapshot } from './normalized-text-snapshot';

/** Deterministic PRNG so a failing case reproduces from its seed. */
function mulberry32(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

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
    for (let seed = 1; seed <= 5000; seed += 1) {
      const random = mulberry32(seed);
      const int = (max: number) => Math.floor(random() * max);
      const runs = [
        { id: 'run-0', start: 0, length: 40 },
        { id: 'run-1', start: 40, length: 40 },
        // A repeated id: ranges use its first run, ordering its last.
        ...(random() < 0.1 ? [{ id: 'run-0', start: 60, length: 20 }] : []),
      ];
      const snapshot = snapshotWithRuns(runs);
      const spans = Array.from({ length: int(12) }, () => {
        const runId = random() < 0.05 ? 'run-missing' : `run-${int(2)}`;
        const start = int(36);
        // Long spans nest shorter ones; overlap is common.
        return span(runId, start, start + 1 + int(random() < 0.3 ? 30 : 5));
      });
      const keep: CommittedTermSpan[] = [];
      const insert: CommittedTermSpan[] = [];
      for (const item of orderSpansByAbsoluteOffset(snapshot, spans)) {
        (random() < 0.5 ? keep : insert).push(item);
      }

      expect({ seed, conflict: firstInsertConflict(snapshot, keep, insert) })
        .toEqual({ seed, conflict: pairwiseConflict(snapshot, keep, insert) });
    }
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
