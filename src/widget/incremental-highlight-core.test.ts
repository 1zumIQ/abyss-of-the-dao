import { describe, expect, it } from '@jest/globals';
import {
  advanceHighlightState,
  markHighlightApplied,
  type HighlightMessageState,
} from './incremental-highlight-core';
import type { NormalizedTextSnapshot } from './normalized-text-snapshot';
import { createTermMatcher } from './term-matcher';
import type { TermIndex } from '@/modules/catalog/terms/index';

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

function snapshotFromRuns(texts: readonly string[], versionToken: string): NormalizedTextSnapshot {
  let offset = 0;
  const segments = texts.map((text, index) => {
    const start = offset;
    const end = start + text.length;
    offset = end;
    return {
      text,
      start,
      end,
      boundaryBefore: index === 0 ? 'transparent' as const : 'forced-break' as const,
      boundaryAfter: index === texts.length - 1 ? 'transparent' as const : 'forced-break' as const,
    };
  });

  return {
    aggregateText: texts.join(''),
    segments,
    matchableRuns: segments.map((segment, index) => ({
      id: `run-${index}`,
      text: segment.text,
      start: segment.start,
      end: segment.end,
      segmentIndexes: [index],
    })),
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

  it('commits matches through closed runs while keeping only the terminal run unstable', () => {
    const result = advanceHighlightState({
      messageId: 2,
      snapshot: snapshotFromRuns(['旁白林雪', '后续内容'], 'multi-run-stream'),
      matcher,
      mode: 'streaming',
      maxMatches: 10,
    });

    // Future right-appends can only extend the terminal run. A semantic boundary
    // already closes run-0, so its trailing term must be visible mid-stream.
    expect(result.spans).toEqual([
      expect.objectContaining({
        runId: 'run-0',
        text: '林雪',
        start: 2,
        end: 4,
      }),
    ]);
    expect(result.state.lastStableBoundaryByRunId).toEqual({
      'run-0': 4,
      'run-1': 0,
    });
    expect(result.state.pendingTail).toEqual({
      runId: 'run-1',
      start: 0,
      text: '后续内容',
    });
  });

  it('does not let retained overlap matches consume the budget for newly stable terms', () => {
    const first = advanceHighlightState({
      messageId: 3,
      snapshot: snapshotFromText('林雪aaaaaa境界bbbb', 'budget-before'),
      matcher,
      mode: 'streaming',
      maxMatches: 3,
    });
    expect(first.spans.map((span) => span.text)).toEqual(['林雪', '境界']);

    const appended = advanceHighlightState({
      messageId: 3,
      previous: first.state,
      snapshot: snapshotFromText('林雪aaaaaa境界bbbb林雪xxxx', 'budget-after'),
      matcher,
      mode: 'streaming',
      maxMatches: 3,
    });

    // The overlap rematch sees 境界 again before the appended 林雪. That
    // duplicate must not exhaust the one remaining accepted-match slot.
    expect(appended.spans.map((span) => span.text)).toEqual(['林雪', '境界', '林雪']);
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

  it('skips needsApply on tail-only final-flush when spans and token match', () => {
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

    // Equal committed set → no forced DOM write; controller root proof is the gate.
    expect(flushed.reason).toBe('final-flush');
    expect(flushed.needsApply).toBe(false);
    expect(flushed.state.streamingActive).toBe(false);
  });

  it('tail-only final-flush commits unstable suffix without dropping stable spans', () => {
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }, termIndex.records[1]],
    });

    let state = advanceHighlightState({
      messageId: 27,
      snapshot: snapshotFromText('林雪说了境界', 's1'),
      matcher: shortMatcher,
      mode: 'streaming',
      maxMatches: 10,
    }).state;
    state = markHighlightApplied({ ...state, streamingActive: true }, 's1');

    // 林雪 should be stable; 境界 may still be in the unstable window.
    expect(state.committedSpans.some((span) => span.text === '林雪')).toBe(true);

    const flushed = advanceHighlightState({
      messageId: 27,
      previous: state,
      snapshot: snapshotFromText('林雪说了境界体系', 's2'),
      matcher: shortMatcher,
      mode: 'final-flush',
      maxMatches: 10,
    });

    expect(flushed.reason).toBe('final-flush');
    expect(flushed.state.streamingActive).toBe(false);
    expect(flushed.state.pendingTail).toBeUndefined();
    expect(flushed.spans.some((span) => span.text === '林雪')).toBe(true);
    expect(flushed.spans.some((span) => span.text === '境界体系')).toBe(true);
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

  it('promotes 林雪 mid-stream on pure-append once stableEnd passes term end', () => {
    // maxTermLength=2 → unstable=1; "林雪" ends at 2 so needs length >= 3 to commit.
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪'],
      }],
    });

    let state = advanceHighlightState({
      messageId: 28,
      snapshot: snapshotFromText('林雪', 't0'),
      matcher: shortMatcher,
      mode: 'streaming',
      maxMatches: 10,
    }).state;
    expect(state.committedSpans).toHaveLength(0);

    state = markHighlightApplied({ ...state, streamingActive: true }, 't0');
    const promoted = advanceHighlightState({
      messageId: 28,
      previous: state,
      snapshot: snapshotFromText('林雪说', 't1'),
      matcher: shortMatcher,
      mode: 'streaming',
      maxMatches: 10,
    });

    expect(promoted.reason).toBe('incremental-append');
    expect(promoted.spans).toEqual([
      expect.objectContaining({ text: '林雪', start: 0, end: 2 }),
    ]);
    expect(promoted.needsApply).toBe(true);
  });

  it('retains early max-length stable term through tail-only final-flush with filler', () => {
    // maxTermLength=5 (广寒宫圣女), unstable=4. Commit term then grow with trailing filler.
    let state = advanceHighlightState({
      messageId: 29,
      snapshot: snapshotFromText('广寒宫圣女完了完了完', 'f1'),
      matcher,
      mode: 'streaming',
      maxMatches: 10,
    }).state;
    // With expanded search, term ending at 5 should commit when length=9 (stableEnd=5).
    expect(state.committedSpans).toEqual([
      expect.objectContaining({ text: '广寒宫圣女', start: 0, end: 5 }),
    ]);
    state = markHighlightApplied({ ...state, streamingActive: true }, 'f1');

    const flushed = advanceHighlightState({
      messageId: 29,
      previous: state,
      snapshot: snapshotFromText('广寒宫圣女完了完了完', 'f1'),
      matcher,
      mode: 'final-flush',
      maxMatches: 10,
    });

    expect(flushed.reason).toBe('final-flush');
    expect(flushed.spans).toEqual([
      expect.objectContaining({ text: '广寒宫圣女', start: 0, end: 5 }),
    ]);
  });

  it('falls through to full reconcile when aggregate matches but run texts re-partition', () => {
    // Same aggregate + same run *count* but different per-run texts.
    // detectPureAppend is false; the old weak OR would have wrongly taken tail-only
    // and retained a stale 境界@0-2 on a run that is now only "界呀".
    // maxTermLength=2 → unstable=1 so retainBefore on len-3 runs keeps early spans.
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [
        {
          ...termIndex.records[0],
          terms: ['林雪'],
        },
        {
          ...termIndex.records[1],
          terms: ['境界'],
        },
      ],
    });

    const first = advanceHighlightState({
      messageId: 30,
      snapshot: {
        aggregateText: '林雪啊境界呀',
        segments: [
          {
            text: '林雪啊',
            start: 0,
            end: 3,
            boundaryBefore: 'transparent',
            boundaryAfter: 'forced-break',
          },
          {
            text: '境界呀',
            start: 3,
            end: 6,
            boundaryBefore: 'forced-break',
            boundaryAfter: 'transparent',
          },
        ],
        matchableRuns: [
          {
            id: 'run-0',
            text: '林雪啊',
            start: 0,
            end: 3,
            segmentIndexes: [0],
          },
          {
            id: 'run-1',
            text: '境界呀',
            start: 3,
            end: 6,
            segmentIndexes: [1],
          },
        ],
        versionToken: 'split-a',
      },
      matcher: shortMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    expect(first.spans).toEqual(expect.arrayContaining([
      expect.objectContaining({ text: '林雪', runId: 'run-0', start: 0, end: 2 }),
      expect.objectContaining({ text: '境界', runId: 'run-1', start: 0, end: 2 }),
    ]));
    const applied = markHighlightApplied({
      ...first.state,
      streamingActive: true,
      committedSpans: first.spans,
    }, 'split-a');

    const resegmented = advanceHighlightState({
      messageId: 30,
      previous: applied,
      snapshot: {
        aggregateText: '林雪啊境界呀',
        segments: [
          {
            text: '林雪啊境',
            start: 0,
            end: 4,
            boundaryBefore: 'transparent',
            boundaryAfter: 'forced-break',
          },
          {
            text: '界呀',
            start: 4,
            end: 6,
            boundaryBefore: 'forced-break',
            boundaryAfter: 'transparent',
          },
        ],
        matchableRuns: [
          {
            id: 'run-0',
            text: '林雪啊境',
            start: 0,
            end: 4,
            segmentIndexes: [0],
          },
          {
            id: 'run-1',
            text: '界呀',
            start: 4,
            end: 6,
            segmentIndexes: [1],
          },
        ],
        versionToken: 'split-b',
      },
      matcher: shortMatcher,
      mode: 'final-flush',
      maxMatches: 10,
    });

    // Full reconcile path (not tail-only with stale run-local offsets).
    expect(resegmented.reason).toBe('final-flush');
    expect(resegmented.state.streamingActive).toBe(false);
    // 林雪 still matches inside the first re-partitioned run.
    expect(resegmented.spans.some((span) => span.text === '林雪' && span.runId === 'run-0')).toBe(true);
    // Discriminator: tail-only would retain stale 境界@0-2 on run-1 ("界呀").
    // Full rematch must drop it — "界呀" does not contain 境界.
    expect(resegmented.spans.some((span) => span.text === '境界')).toBe(false);
    expect(resegmented.spans.some((span) => span.runId === 'run-1')).toBe(false);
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
