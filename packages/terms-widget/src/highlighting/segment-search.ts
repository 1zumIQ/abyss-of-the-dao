import type { NormalizedTextSegment } from './normalized-text-snapshot';

/**
 * Snapshot segments are contiguous and ordered by `[start, end]`, so lookups by
 * aggregate offset binary-search instead of scanning every segment.
 */

/** The first position in `[low, high)` whose segment ends at or after `offset` (`> offset` when `strict`), else `high`. */
function lowerBoundByEnd(
  segmentAt: (position: number) => NormalizedTextSegment,
  low: number,
  high: number,
  offset: number,
  strict: boolean,
): number {
  let lower = low;
  let upper = high;
  while (lower < upper) {
    const middle = (lower + upper) >>> 1;
    const end = segmentAt(middle).end;
    if (end < offset || (strict && end === offset)) {
      lower = middle + 1;
    } else {
      upper = middle;
    }
  }
  return lower;
}

/** The index of the first segment ending at or after `offset`; `segments.length` when none does. */
export function firstSegmentEndingFrom(
  segments: readonly NormalizedTextSegment[],
  offset: number,
): number {
  return lowerBoundByEnd((position) => segments[position], 0, segments.length, offset, false);
}

/**
 * The position in a run's ordered `segmentIndexes` of its first segment ending
 * at or after `offset` (after it when `strict`); `segmentIndexes.length` when none does.
 */
export function firstRunSegmentEndingFrom(
  segments: readonly NormalizedTextSegment[],
  segmentIndexes: readonly number[],
  offset: number,
  strict: boolean,
): number {
  return lowerBoundByEnd(
    (position) => segments[segmentIndexes[position]],
    0,
    segmentIndexes.length,
    offset,
    strict,
  );
}

/** A run's segments overlapping `[start, end)`, in order. */
export function runSegmentsTouching(
  segments: readonly NormalizedTextSegment[],
  segmentIndexes: readonly number[],
  start: number,
  end: number,
): number[] {
  const touched: number[] = [];
  for (
    let position = firstRunSegmentEndingFrom(segments, segmentIndexes, start, true);
    position < segmentIndexes.length;
    position += 1
  ) {
    const segmentIndex = segmentIndexes[position];
    if (segments[segmentIndex].start >= end) {
      break;
    }
    touched.push(segmentIndex);
  }
  return touched;
}
