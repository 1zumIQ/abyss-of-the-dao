import { describe, expect, it } from '@jest/globals';
import { advanceHighlightState, type HighlightMessageState } from './incremental-highlight-core';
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
});
