// @vitest-environment node

import { describe, expect, it } from 'vitest';

import type { NormalizedTextSegment } from './normalized-text-snapshot';
import { firstSegmentEndingFrom, runSegmentsTouching } from './segment-search';

const MAX_TEXT_LENGTH = 7;

/** Every split of `length` code units into non-empty, contiguous segments. */
function segmentations(length: number): NormalizedTextSegment[][] {
  if (length === 0) return [[]];
  const result: NormalizedTextSegment[][] = [];
  for (let mask = 0; mask < 2 ** (length - 1); mask += 1) {
    const segments: NormalizedTextSegment[] = [];
    let start = 0;
    for (let cut = 1; cut <= length; cut += 1) {
      if (cut === length || mask & (1 << (cut - 1))) {
        segments.push({
          text: 'x'.repeat(cut - start),
          start,
          end: cut,
          boundaryBefore: 'transparent',
          boundaryAfter: 'transparent',
        });
        start = cut;
      }
    }
    result.push(segments);
  }
  return result;
}

describe('segment search', () => {
  it(`for every segmentation of up to ${MAX_TEXT_LENGTH} units and every offset, finds the first segment a linear scan finds`, () => {
    for (let length = 0; length <= MAX_TEXT_LENGTH; length += 1) {
      for (const segments of segmentations(length)) {
        for (let offset = 0; offset <= length + 1; offset += 1) {
          const linear = segments.findIndex((segment) => segment.end >= offset);
          expect(firstSegmentEndingFrom(segments, offset)).toBe(linear === -1 ? segments.length : linear);
        }
      }
    }
  });

  it(`for every run and every range over up to ${MAX_TEXT_LENGTH} units, lists exactly the run segments overlapping the range`, () => {
    for (let length = 1; length <= MAX_TEXT_LENGTH; length += 1) {
      for (const segments of segmentations(length)) {
        for (let first = 0; first < segments.length; first += 1) {
          for (let last = first + 1; last <= segments.length; last += 1) {
            const segmentIndexes = Array.from({ length: last - first }, (_, position) => first + position);
            for (let start = 0; start <= length; start += 1) {
              for (let end = start + 1; end <= length; end += 1) {
                const linear = segmentIndexes.filter((index) => segments[index]!.start < end && segments[index]!.end > start);
                expect(runSegmentsTouching(segments, segmentIndexes, start, end)).toEqual(linear);
              }
            }
          }
        }
      }
    }
  });
});
