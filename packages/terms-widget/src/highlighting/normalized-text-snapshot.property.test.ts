import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { TermIndex } from '@daoyuan/content/terms/index';

import { applyCommittedSpans, collectWidgetTerms, unwrapWidgetTerms } from './dom-applier';
import { advanceHighlightState } from './incremental-core';
import { extractNormalizedTextSnapshot, type NormalizedTextSnapshot } from './normalized-text-snapshot';
import { compileScanRules, DEFAULT_AUTO_INSTALL_SCAN_RULES } from './scan-rules';
import { createTermMatcher } from './term-matcher';

const WIDGET_ID = 'w-property';
const scanRules = compileScanRules({
  roots: DEFAULT_AUTO_INSTALL_SCAN_RULES.roots,
  skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
});

const TERMS = ['林雪', '雪', '境界', '境界体系', '体系'] as const;
const index: TermIndex = {
  sourceVersion: 'v52',
  generatedAt: '2026-07-06T00:00:00.000Z',
  canonicalOrigin: 'https://daoyuan.mayuworld.com',
  assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
  appOrigin: 'https://daoyuan.mayuworld.com',
  records: TERMS.map((term, position) => ({
    id: `lore:${position}`,
    kind: 'lore',
    title: term,
    terms: [term],
    summary: term,
    href: `https://daoyuan.mayuworld.com/v52/lore/${position}`,
    embedHref: `https://daoyuan.mayuworld.com/embed/v52/lore/${position}`,
  })),
};
const matcher = createTermMatcher(index);

type Piece =
  | Readonly<{ kind: 'text' | 'stream-segment' | 'emphasis'; text: string }>
  | Readonly<{ kind: 'break' }>;

// Plain text, stream-fade wrappers that split words anywhere, whitespace
// gaps, line breaks and semantic hosts: the shapes a streamed reply takes.
const pieceArb: fc.Arbitrary<Piece> = fc.oneof(
  fc.record({
    kind: fc.constantFrom('text' as const, 'stream-segment' as const, 'emphasis' as const),
    // One node often holds a term among other text, or part of one.
    text: fc.oneof(
      fc.array(fc.constantFrom(...TERMS, '林', '境', '界体', '系完', '，', 'a'), { minLength: 1, maxLength: 3 })
        .map((words) => words.join('')),
      fc.constantFrom(' ', '\n'),
    ),
  }),
  fc.constant({ kind: 'break' as const }),
);

function render(pieces: readonly Piece[]): HTMLElement {
  document.body.replaceChildren();
  const root = document.createElement('div');
  root.className = 'mes_text';
  for (const piece of pieces) {
    if (piece.kind === 'break') {
      root.append(document.createElement('br'));
      continue;
    }
    if (piece.kind === 'text') {
      root.append(piece.text);
      continue;
    }
    const host = document.createElement(piece.kind === 'emphasis' ? 'em' : 'span');
    if (piece.kind === 'stream-segment') host.className = 'text_segment';
    host.append(piece.text);
    root.append(host);
  }
  document.body.append(root);
  return root;
}

function snapshot(root: Element, budget?: Parameters<typeof extractNormalizedTextSnapshot>[1]['budget']) {
  return extractNormalizedTextSnapshot(root, { scanRules, widgetId: WIDGET_ID, budget });
}

/** What a later scan of the message reads: its text, its runs and its version. */
function reading(result: ReturnType<typeof snapshot>) {
  if (result.status !== 'ok') return result;
  const { aggregateText, matchableRuns, versionToken } = result.snapshot;
  return { aggregateText, runs: matchableRuns.map(({ start, end, text }) => [start, end, text]), versionToken };
}

describe('normalized text snapshots around applied terms', () => {
  it('reads the same text, runs and version bare, with applied terms and after unwrapping', () => {
    fc.assert(
      fc.property(fc.array(pieceArb, { maxLength: 14 }), fc.integer({ min: 1, max: 6 }), (pieces, maxMatches) => {
        const root = render(pieces);
        const text = root.textContent;
        const bare = snapshot(root);
        expect(bare.status).toBe('ok');
        if (bare.status !== 'ok') return;

        const { spans } = advanceHighlightState({
          messageId: 1,
          snapshot: bare.snapshot,
          matcher,
          mode: 'reconcile',
          maxMatches,
        });
        expect(spans.length).toBeLessThanOrEqual(maxMatches);

        const applied = applyCommittedSpans({ root, snapshot: bare.snapshot, spans, widgetId: WIDGET_ID });
        expect(applied.status).toBe('applied');
        const terms = collectWidgetTerms(root, WIDGET_ID);
        expect(terms.map((term) => term.textContent)).toEqual(
          [...spans].sort((left, right) => absoluteStart(bare.snapshot, left) - absoluteStart(bare.snapshot, right))
            .map((span) => span.text),
        );
        expect(root.textContent).toBe(text);
        expect(reading(snapshot(root))).toEqual(reading(bare));

        unwrapWidgetTerms(root, WIDGET_ID);
        expect(collectWidgetTerms(root, WIDGET_ID)).toEqual([]);
        expect(root.textContent).toBe(text);
        expect(reading(snapshot(root))).toEqual(reading(bare));
      }),
      { numRuns: 200, seed: 20261223 },
    );
  });

  it('extracts within a budget exactly when the unbounded snapshot fits it', () => {
    fc.assert(
      fc.property(
        fc.array(pieceArb, { maxLength: 14 }),
        fc.integer({ min: 0, max: 30 }),
        fc.integer({ min: 0, max: 16 }),
        (pieces, maxCharactersPerSnapshot, maxSegmentsPerSnapshot) => {
          const root = render(pieces);
          const unbounded = snapshot(root);
          if (unbounded.status !== 'ok') throw new Error(unbounded.reason);
          const fits = unbounded.snapshot.aggregateText.length <= maxCharactersPerSnapshot
            && unbounded.snapshot.segments.length <= maxSegmentsPerSnapshot;

          const bounded = snapshot(root, { maxCharactersPerSnapshot, maxSegmentsPerSnapshot });
          expect(bounded.status).toBe(fits ? 'ok' : 'budget-exceeded');
          if (fits) expect(reading(bounded)).toEqual(reading(unbounded));
        },
      ),
      { numRuns: 200, seed: 20261224 },
    );
  });
});

function absoluteStart(snapshotValue: NormalizedTextSnapshot, span: { runId: string; start: number }): number {
  const run = snapshotValue.matchableRuns.find(({ id }) => id === span.runId);
  return (run?.start ?? 0) + span.start;
}
