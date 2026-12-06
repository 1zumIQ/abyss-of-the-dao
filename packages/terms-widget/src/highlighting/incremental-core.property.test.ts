// @vitest-environment node

import { describe, expect, it } from 'vitest';
import type { TermIndex } from '@daoyuan/content/terms/index';

import {
  advanceHighlightState,
  type CommittedTermSpan,
  type HighlightMessageState,
} from './incremental-core';
import type { NormalizedTextSnapshot } from './normalized-text-snapshot';
import { createTermMatcher } from './term-matcher';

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

function matcherForTerms(terms: readonly string[]) {
  const index: TermIndex = {
    sourceVersion: 'v52',
    generatedAt: '2026-07-06T00:00:00.000Z',
    canonicalOrigin: 'https://daoyuan.mayuworld.com',
    assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
    appOrigin: 'https://daoyuan.mayuworld.com',
    records: terms.map((term, index) => ({
      id: `lore:${index}`,
      kind: 'lore',
      title: term,
      terms: [term],
      summary: term,
      href: `https://daoyuan.mayuworld.com/v52/lore/${index}`,
      embedHref: `https://daoyuan.mayuworld.com/embed/v52/lore/${index}`,
    })),
  };
  return createTermMatcher(index);
}

/** `|` closes a matchable run, as a forced break does; empty runs are not matchable. */
function snapshotOf(text: string): NormalizedTextSnapshot {
  let offset = 0;
  const segments = text.split('|').map((part, index, parts) => {
    const start = offset;
    offset += part.length;
    return {
      text: part,
      start,
      end: offset,
      boundaryBefore: index === 0 ? 'transparent' as const : 'forced-break' as const,
      boundaryAfter: index === parts.length - 1 ? 'transparent' as const : 'forced-break' as const,
    };
  });
  return {
    aggregateText: segments.map((segment) => segment.text).join(''),
    segments,
    matchableRuns: segments
      .map((segment, index) => ({
        id: `run-${index}`,
        text: segment.text,
        start: segment.start,
        end: segment.end,
        segmentIndexes: [index],
      }))
      .filter((run) => run.text.length > 0),
    versionToken: text,
  };
}

/** Span identity regardless of the order each path returns them in. */
function spanKeys(spans: readonly CommittedTermSpan[]): string[] {
  return spans.map((span) => `${span.runId}:${span.start}-${span.end}:${span.recordId}`).sort();
}

describe('streamed highlighting', () => {
  it('commits on final flush exactly what one scan of the final text commits', () => {
    for (let seed = 1; seed <= 3000; seed += 1) {
      const random = mulberry32(seed);
      const alphabet = random() < 0.5 ? 'ab' : 'abc';
      const word = (min: number, max: number, letters = alphabet) => Array.from(
        { length: min + Math.floor(random() * (max - min + 1)) },
        () => letters[Math.floor(random() * letters.length)],
      ).join('');
      const matcher = matcherForTerms(Array.from({ length: 1 + Math.floor(random() * 5) }, () => word(1, 7)));
      const text = word(0, 30, random() < 0.3 ? `${alphabet}|` : alphabet);
      const maxMatches = random() < 0.2 ? 1 + Math.floor(random() * 4) : 256;

      let state: HighlightMessageState | undefined;
      for (let length = 0; length < text.length;) {
        length = Math.min(text.length, length + 1 + Math.floor(random() * 4));
        state = advanceHighlightState({
          messageId: seed,
          previous: state,
          snapshot: snapshotOf(text.slice(0, length)),
          matcher,
          mode: 'streaming',
          maxMatches,
        }).state;
      }
      const flushed = advanceHighlightState({
        messageId: seed,
        previous: state,
        snapshot: snapshotOf(text),
        matcher,
        mode: 'final-flush',
        maxMatches,
      });
      const single = advanceHighlightState({
        messageId: seed,
        snapshot: snapshotOf(text),
        matcher,
        mode: 'reconcile',
        maxMatches,
      });

      expect({ seed, spans: spanKeys(flushed.spans) }).toEqual({ seed, spans: spanKeys(single.spans) });
    }
  });
});
