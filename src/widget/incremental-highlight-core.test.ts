import { describe, expect, it } from '@jest/globals';
import {
  advanceHighlightState,
  markHighlightApplied,
  type HighlightMessageState,
} from './incremental-highlight-core';
import type { NormalizedTextSnapshot } from './normalized-text-snapshot';
import { createTermMatcher } from './term-matcher';
import type { TermIndex } from './term-index';

const termIndex: TermIndex = {
  schemaVersion: 2,
  sourceVersion: 'v52',
  generatedAt: '2026-07-06T00:00:00.000Z',
  canonicalOrigin: 'https://daoyuan.mayuworld.com',
  assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
  appOrigin: 'https://daoyuan.mayuworld.com',
  records: [
    {
      id: 'character:林雪',
      kind: 'character',
      title: '林雪',
      terms: ['林雪', '广寒宫圣女'],
      summary: '广寒宫圣女',
      href: 'https://daoyuan.mayuworld.com/v52/characters/linxue',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/linxue',
      priority: 10,
    },
    {
      id: 'lore:境界体系:1',
      kind: 'lore',
      title: '境界',
      terms: ['境界', '境界体系'],
      summary: '境界体系',
      href: 'https://daoyuan.mayuworld.com/v52/lore/jingjie',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/lore/jingjie',
      priority: 20,
    },
  ],
};

const matcher = createTermMatcher(termIndex);

function snapshotFromText(text: string, versionToken = text): NormalizedTextSnapshot {
  return {
    aggregateText: text,
    segments: [{
      text,
      start: 0,
      end: text.length,
      boundaryBefore: 'transparent',
      boundaryAfter: 'transparent',
    }],
    matchableRuns: [{
      id: 'run-0',
      text,
      start: 0,
      end: text.length,
      segmentIndexes: [0],
    }],
    versionToken,
  };
}

describe('advanceHighlightState', () => {
  it('keys state by messageId and commits stable matches on reconcile', () => {
    const result = advanceHighlightState({
      messageId: 42,
      snapshot: snapshotFromText('林雪出现'),
      matcher,
      mode: 'reconcile',
      maxMatches: 10,
    });

    expect(result.state.messageId).toBe(42);
    expect(result.state.streamingActive).toBe(false);
    expect(result.spans).toEqual([
      expect.objectContaining({ text: '林雪', recordId: 'character:林雪', start: 0, end: 2 }),
    ]);
  });

  it('keeps cross-token prefixes unstable during streaming (境界 → 境界体系)', () => {
    let state: HighlightMessageState | undefined;

    const first = advanceHighlightState({
      messageId: 1,
      previous: state,
      snapshot: snapshotFromText('我看了境界'),
      matcher,
      mode: 'streaming',
      maxMatches: 10,
    });
    state = first.state;

    // maxTermLength is 5 (广寒宫圣女) => unstable 4; "境界" ends inside the unstable window.
    expect(first.spans.some((span) => span.text === '境界')).toBe(false);
    expect(state.streamingActive).toBe(true);
    expect(state.pendingTail).toBeDefined();

    const second = advanceHighlightState({
      messageId: 1,
      previous: state,
      snapshot: snapshotFromText('我看了境界体系'),
      matcher,
      mode: 'streaming',
      maxMatches: 10,
    });
    state = second.state;

    expect(second.reason).toBe('incremental-append');
    expect(second.spans.some((span) => span.text === '境界')).toBe(false);
    expect(second.spans.some((span) => span.text === '境界体系')).toBe(false);

    const flushed = advanceHighlightState({
      messageId: 1,
      previous: state,
      snapshot: snapshotFromText('我看了境界体系'),
      matcher,
      mode: 'final-flush',
      maxMatches: 10,
    });

    expect(flushed.state.streamingActive).toBe(false);
    expect(flushed.spans).toEqual([
      expect.objectContaining({ text: '境界体系', recordId: 'lore:境界体系:1' }),
    ]);
  });

  it('keeps 广寒 incomplete until enough text arrives or final flush', () => {
    let state: HighlightMessageState | undefined;

    const partial = advanceHighlightState({
      messageId: 7,
      previous: state,
      snapshot: snapshotFromText('见到了广寒'),
      matcher,
      mode: 'streaming',
      maxMatches: 10,
    });
    state = partial.state;
    expect(partial.spans).toHaveLength(0);

    const complete = advanceHighlightState({
      messageId: 7,
      previous: state,
      snapshot: snapshotFromText('见到了广寒宫圣女'),
      matcher,
      mode: 'streaming',
      maxMatches: 10,
    });
    state = complete.state;

    // Still may be pending depending on unstable window (max term length 5, unstable 4).
    // Final flush always commits.
    const flushed = advanceHighlightState({
      messageId: 7,
      previous: state,
      snapshot: snapshotFromText('见到了广寒宫圣女'),
      matcher,
      mode: 'final-flush',
      maxMatches: 10,
    });

    expect(flushed.spans).toEqual([
      expect.objectContaining({ text: '广寒宫圣女', recordId: 'character:林雪' }),
    ]);
  });

  it('falls back to full reconcile on rollback / shortening', () => {
    let state = advanceHighlightState({
      messageId: 3,
      snapshot: snapshotFromText('林雪出现了'),
      matcher,
      mode: 'streaming',
      maxMatches: 10,
    }).state;

    state = {
      ...state,
      streamingActive: true,
      committedSpans: state.committedSpans,
    };

    // Force a committed baseline then shorten.
    state = advanceHighlightState({
      messageId: 3,
      previous: state,
      snapshot: snapshotFromText('林雪出现了更多文字填充'),
      matcher,
      mode: 'streaming',
      maxMatches: 10,
    }).state;

    const rolledBack = advanceHighlightState({
      messageId: 3,
      previous: state,
      snapshot: snapshotFromText('林雪'),
      matcher,
      mode: 'streaming',
      maxMatches: 10,
    });

    expect(rolledBack.reason).toBe('non-pure-append');
    expect(rolledBack.state.lastFallbackReason).toBe('non-pure-append');
  });

  it('reapplies when text is unchanged but snapshot version drifts', () => {
    const first = advanceHighlightState({
      messageId: 9,
      snapshot: snapshotFromText('林雪', 'v1'),
      matcher,
      mode: 'reconcile',
      maxMatches: 10,
    });

    const applied = {
      ...first.state,
      lastAppliedVersionToken: 'v1',
    };

    const drifted = advanceHighlightState({
      messageId: 9,
      previous: applied,
      snapshot: snapshotFromText('林雪', 'v2'),
      matcher,
      mode: 'reconcile',
      maxMatches: 10,
    });

    expect(drifted.needsApply).toBe(true);
    expect(drifted.spans).toEqual([
      expect.objectContaining({ text: '林雪' }),
    ]);
  });

  it('retains stable committed spans across pure appends', () => {
    // With only short terms, early text can commit during streaming.
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });

    const state = advanceHighlightState({
      messageId: 11,
      snapshot: snapshotFromText('林雪说'),
      matcher: shortMatcher,
      mode: 'streaming',
      maxMatches: 10,
    }).state;

    expect(state.committedSpans).toEqual([
      expect.objectContaining({ text: '林雪' }),
    ]);

    const appended = advanceHighlightState({
      messageId: 11,
      previous: state,
      snapshot: snapshotFromText('林雪说话了很久'),
      matcher: shortMatcher,
      mode: 'streaming',
      maxMatches: 10,
    });

    expect(appended.reason).toBe('incremental-append');
    expect(appended.spans).toEqual([
      expect.objectContaining({ text: '林雪', start: 0, end: 2 }),
    ]);
  });

  it('keeps needsApply false on pure append when committed spans are unchanged', () => {
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });

    const first = advanceHighlightState({
      messageId: 21,
      snapshot: snapshotFromText('林雪说', 't1'),
      matcher: shortMatcher,
      mode: 'streaming',
      maxMatches: 10,
    });
    const applied = {
      ...first.state,
      lastAppliedVersionToken: 't1',
      streamingActive: true,
    };

    const appended = advanceHighlightState({
      messageId: 21,
      previous: applied,
      snapshot: snapshotFromText('林雪说话了很久', 't2'),
      matcher: shortMatcher,
      mode: 'streaming',
      maxMatches: 10,
    });

    expect(appended.reason).toBe('incremental-append');
    expect(appended.spans).toEqual([
      expect.objectContaining({ text: '林雪', start: 0, end: 2 }),
    ]);
    // Host safety belongs to the live-DOM proof in the controller; the pure
    // state machine should not force a full unwrap/reapply on text growth alone.
    expect(appended.needsApply).toBe(false);
  });

  it('returns needsApply false for identical re-advance after markHighlightApplied', () => {
    // Short terms so "林雪" sits fully inside the stable prefix during streaming.
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });

    const first = advanceHighlightState({
      messageId: 22,
      snapshot: snapshotFromText('林雪说了很久', 'same'),
      matcher: shortMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });

    const applied = markHighlightApplied(first.state, 'same');

    const again = advanceHighlightState({
      messageId: 22,
      previous: applied,
      snapshot: snapshotFromText('林雪说了很久', 'same'),
      matcher: shortMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });

    // reconcile force-applies by reason even with same token/spans.
    expect(again.needsApply).toBe(true);

    // Identical pure-append (zero growth) with equal token + equal spans → no apply.
    const identicalStreaming = advanceHighlightState({
      messageId: 22,
      previous: markHighlightApplied({
        ...first.state,
        streamingActive: true,
        lastSnapshot: first.state.lastSnapshot,
        committedSpans: first.spans,
      }, first.state.lastSnapshot.versionToken),
      snapshot: snapshotFromText('林雪说了很久', first.state.lastSnapshot.versionToken),
      matcher: shortMatcher,
      mode: 'streaming',
      maxMatches: 10,
    });

    expect(identicalStreaming.reason).toBe('incremental-append');
    expect(identicalStreaming.needsApply).toBe(false);
  });

  it('forces needsApply for final-flush even when spans and token match', () => {
    const first = advanceHighlightState({
      messageId: 23,
      snapshot: snapshotFromText('林雪', 'v'),
      matcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    const applied = markHighlightApplied(first.state, 'v');

    const flushed = advanceHighlightState({
      messageId: 23,
      previous: applied,
      snapshot: snapshotFromText('林雪', 'v'),
      matcher,
      mode: 'final-flush',
      maxMatches: 10,
    });

    expect(flushed.needsApply).toBe(true);
  });

  it('forces needsApply on dom-drift-reapply when text is unchanged but structure/token drifts', () => {
    // Same aggregate text but different matchable run geometry → not pure-append,
    // so full reconcile reports dom-drift-reapply under live streaming.
    const first = advanceHighlightState({
      messageId: 24,
      snapshot: {
        aggregateText: '林雪',
        segments: [{
          text: '林雪',
          start: 0,
          end: 2,
          boundaryBefore: 'transparent',
          boundaryAfter: 'transparent',
        }],
        matchableRuns: [{
          id: 'run-0',
          text: '林雪',
          start: 0,
          end: 2,
          segmentIndexes: [0],
        }],
        versionToken: 'v1',
      },
      matcher,
      mode: 'streaming',
      maxMatches: 10,
    });
    const applied = markHighlightApplied({
      ...first.state,
      streamingActive: true,
    }, 'v1');

    const drifted = advanceHighlightState({
      messageId: 24,
      previous: applied,
      snapshot: {
        aggregateText: '林雪',
        segments: [
          {
            text: '林',
            start: 0,
            end: 1,
            boundaryBefore: 'transparent',
            boundaryAfter: 'forced-break',
          },
          {
            text: '雪',
            start: 1,
            end: 2,
            boundaryBefore: 'forced-break',
            boundaryAfter: 'transparent',
          },
        ],
        matchableRuns: [
          {
            id: 'run-0',
            text: '林',
            start: 0,
            end: 1,
            segmentIndexes: [0],
          },
          {
            id: 'run-1',
            text: '雪',
            start: 1,
            end: 2,
            segmentIndexes: [1],
          },
        ],
        versionToken: 'v2',
      },
      matcher,
      mode: 'streaming',
      maxMatches: 10,
    });

    expect(drifted.reason).toBe('dom-drift-reapply');
    expect(drifted.needsApply).toBe(true);
  });

  it('forces needsApply when pure append commits a new span', () => {
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });

    // First stream: text too short for a stable commit (unstable window swallows the match).
    const first = advanceHighlightState({
      messageId: 25,
      snapshot: snapshotFromText('林', 'a'),
      matcher: shortMatcher,
      mode: 'streaming',
      maxMatches: 10,
    });
    const applied = markHighlightApplied({
      ...first.state,
      streamingActive: true,
    }, 'a');
    expect(applied.committedSpans).toHaveLength(0);

    // Pure append completes the term and enough trailing text to commit.
    const appended = advanceHighlightState({
      messageId: 25,
      previous: applied,
      snapshot: snapshotFromText('林雪说了很久', 'b'),
      matcher: shortMatcher,
      mode: 'streaming',
      maxMatches: 10,
    });

    expect(appended.reason).toBe('incremental-append');
    expect(appended.spans.some((span) => span.text === '林雪')).toBe(true);
    expect(appended.needsApply).toBe(true);
  });

  it('does not need apply for empty initial snapshot', () => {
    const empty = advanceHighlightState({
      messageId: 26,
      snapshot: snapshotFromText('', 'empty'),
      matcher,
      mode: 'streaming',
      maxMatches: 10,
    });

    expect(empty.spans).toHaveLength(0);
    expect(empty.needsApply).toBe(false);
  });
});
