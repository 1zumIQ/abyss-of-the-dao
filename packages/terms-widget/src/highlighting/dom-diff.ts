import {
  TERM_CANDIDATE_IDS_ATTRIBUTE,
  TERM_ID_ATTRIBUTE,
  WIDGET_ID_ATTRIBUTE,
} from './dom-attributes';
import { rangesOverlap, type CommittedTermSpan } from './incremental-core';
import type { MatchableTextRun, NormalizedTextSnapshot } from './normalized-text-snapshot';
import { runSegmentsTouching } from './segment-search';

/**
 * Differential DOM apply plan: keep stable live terms, unwrap stale ones,
 * wrap only missing desired spans. Falls back to full when matching is ambiguous.
 */
type HighlightDiffPlan =
  | {
    mode: 'full';
    reason: string;
    desiredSpans: readonly CommittedTermSpan[];
  }
  | {
    mode: 'differential';
    keep: readonly KeptTermSpan[];
    remove: readonly Element[];
    insert: readonly CommittedTermSpan[];
    desiredSpans: readonly CommittedTermSpan[];
  };

type KeptTermSpan = {
  span: CommittedTermSpan;
  term: Element;
};

type PlanHighlightDiffOptions = {
  /** Live widget-scoped dao-term elements in document order. */
  liveTerms: readonly Element[];
  snapshot: NormalizedTextSnapshot;
  spans: readonly CommittedTermSpan[];
  widgetId: string;
};

/**
 * Build a keep/remove/insert plan by matching live dao-term nodes to desired spans.
 *
 * Matching is greedy in document / absolute-offset order:
 * - same widgetId, recordId, and visible text
 * - snapshot locators for the span still live under the term element
 *
 * Falls back to full reapply when live terms cannot be confidently classified.
 */
export function planHighlightDiff(options: PlanHighlightDiffOptions): HighlightDiffPlan {
  const liveTerms = options.liveTerms;
  const desired = orderSpansByAbsoluteOffset(options.snapshot, options.spans);

  // Empty live DOM: pure constructive apply (no unwrap).
  if (liveTerms.length === 0) {
    return {
      mode: 'differential',
      keep: [],
      remove: [],
      insert: desired,
      desiredSpans: desired,
    };
  }

  // Empty desired with live terms: unwrap-only differential.
  if (desired.length === 0) {
    return {
      mode: 'differential',
      keep: [],
      remove: [...liveTerms],
      insert: [],
      desiredSpans: desired,
    };
  }

  // Exact ordered zip when counts match and every pair owns correctly.
  if (liveTerms.length === desired.length) {
    let exact = true;
    for (let index = 0; index < desired.length; index += 1) {
      if (!termMatchesSpan(options.snapshot, options.widgetId, liveTerms[index], desired[index])) {
        exact = false;
        break;
      }
    }
    if (exact) {
      return {
        mode: 'differential',
        keep: desired.map((span, index) => ({ span, term: liveTerms[index] })),
        remove: [],
        insert: [],
        desiredSpans: desired,
      };
    }
  }

  const keep: KeptTermSpan[] = [];
  const usedTerms = new Set<Element>();
  const usedSpanIndexes = new Set<number>();
  // Live terms of this widget by the attributes and text a span must carry, in document order.
  const liveTermsByIdentity = new Map<string, Element[]>();
  for (const term of liveTerms) {
    if (term.getAttribute(WIDGET_ID_ATTRIBUTE) !== options.widgetId) {
      continue;
    }
    const key = termIdentityKey(
      term.getAttribute(TERM_ID_ATTRIBUTE),
      term.getAttribute(TERM_CANDIDATE_IDS_ATTRIBUTE),
      term.textContent,
    );
    const terms = liveTermsByIdentity.get(key);
    if (terms) {
      terms.push(term);
    } else {
      liveTermsByIdentity.set(key, [term]);
    }
  }

  // Greedy match: for each desired span, find the earliest unused live term that owns it.
  for (let spanIndex = 0; spanIndex < desired.length; spanIndex += 1) {
    const span = desired[spanIndex];
    let matched: Element | undefined;
    const sameIdentity = liveTermsByIdentity.get(
      termIdentityKey(span.recordId, spanCandidateIdsAttribute(span), span.text),
    ) ?? [];
    for (const term of sameIdentity) {
      if (usedTerms.has(term)) {
        continue;
      }
      if (termOwnsSpanText(options.snapshot, span, term)) {
        matched = term;
        break;
      }
    }
    if (matched) {
      keep.push({ span, term: matched });
      usedTerms.add(matched);
      usedSpanIndexes.add(spanIndex);
    }
  }

  const remove = liveTerms.filter((term) => !usedTerms.has(term));
  const insert = desired.filter((_, index) => !usedSpanIndexes.has(index));

  // No reusable terms: full unwrap+reapply is equally cheap and simpler.
  if (keep.length === 0 && remove.length === liveTerms.length && insert.length === desired.length) {
    return {
      mode: 'full',
      reason: 'no-reusable-live-terms',
      desiredSpans: desired,
    };
  }

  // Mixed remove+insert can invalidate snapshot locators when unwrap merges text
  // nodes. Prefer a single full rebuild over a risky partial path.
  if (remove.length > 0 && insert.length > 0) {
    return {
      mode: 'full',
      reason: 'mixed-remove-insert',
      desiredSpans: desired,
    };
  }

  // Kept ranges must not overlap insert ranges (ambiguous ownership / double-wrap risk).
  if (insert.length > 0 && keep.length > 0) {
    const conflict = firstInsertConflict(options.snapshot, keep.map((item) => item.span), insert);
    if (conflict) {
      return { mode: 'full', reason: conflict, desiredSpans: desired };
    }
  }

  return {
    mode: 'differential',
    keep,
    remove,
    insert,
    desiredSpans: desired,
  };
}

export function orderSpansByAbsoluteOffset(
  snapshot: NormalizedTextSnapshot,
  spans: readonly CommittedTermSpan[],
): CommittedTermSpan[] {
  const runStarts = new Map(snapshot.matchableRuns.map((run) => [run.id, run.start]));
  return [...spans].sort((left, right) => {
    const leftStart = (runStarts.get(left.runId) ?? 0) + left.start;
    const rightStart = (runStarts.get(right.runId) ?? 0) + right.start;
    if (leftStart !== rightStart) {
      return leftStart - rightStart;
    }
    return (runStarts.get(left.runId) ?? 0) + left.end - ((runStarts.get(right.runId) ?? 0) + right.end);
  });
}

/**
 * Why inserting beside the kept spans is unsafe: the first insert, in order,
 * that has no snapshot range or overlaps a kept range. Both lists keep the
 * absolute-offset order of the desired spans, so one sweep finds every
 * overlap: a kept range ending at or before an insert's start ends before
 * every later insert too, and when any remaining kept range overlaps the
 * insert, the earliest-starting one does.
 */
export function firstInsertConflict(
  snapshot: NormalizedTextSnapshot,
  keep: readonly CommittedTermSpan[],
  insert: readonly CommittedTermSpan[],
): 'insert-range-unmapped' | 'keep-insert-overlap' | undefined {
  const keepRanges: { start: number; end: number }[] = [];
  for (const span of keep) {
    const range = absoluteSpanRange(snapshot, span);
    if (range) {
      keepRanges.push(range);
    }
  }
  // Order holds unless runs share an id; then each insert checks every kept range.
  let ordered = keepRanges.every((range, index) => index === 0 || keepRanges[index - 1].start <= range.start);
  let previousStart = Number.NEGATIVE_INFINITY;
  let nextKept = 0;
  for (const span of insert) {
    const range = absoluteSpanRange(snapshot, span);
    if (!range) {
      return 'insert-range-unmapped';
    }
    ordered &&= previousStart <= range.start;
    previousStart = range.start;
    if (!ordered) {
      if (keepRanges.some((kept) => rangesOverlap(kept.start, kept.end, range.start, range.end))) {
        return 'keep-insert-overlap';
      }
      continue;
    }
    while (nextKept < keepRanges.length && keepRanges[nextKept].end <= range.start) {
      nextKept += 1;
    }
    const kept = keepRanges[nextKept];
    if (kept && rangesOverlap(kept.start, kept.end, range.start, range.end)) {
      return 'keep-insert-overlap';
    }
  }
  return undefined;
}

export function termMatchesSpan(
  snapshot: NormalizedTextSnapshot,
  widgetId: string,
  term: Element,
  span: CommittedTermSpan,
): boolean {
  return term.getAttribute(WIDGET_ID_ATTRIBUTE) === widgetId
    && term.getAttribute(TERM_ID_ATTRIBUTE) === span.recordId
    && term.getAttribute(TERM_CANDIDATE_IDS_ATTRIBUTE) === spanCandidateIdsAttribute(span)
    && term.textContent === span.text
    && termOwnsSpanText(snapshot, span, term);
}

/** The candidate ids attribute a term carries for a span: only an ambiguous span has one. */
function spanCandidateIdsAttribute(span: CommittedTermSpan): string | null {
  return span.candidateIds && span.candidateIds.length > 1
    ? span.candidateIds.join('\n')
    : null;
}

function termIdentityKey(recordId: string | null, candidateIds: string | null, text: string | null): string {
  return JSON.stringify([recordId, candidateIds, text]);
}

/** Each snapshot's first run of every id; snapshots never change once extracted. */
const runsByIdOfSnapshot = new WeakMap<NormalizedTextSnapshot, Map<string, MatchableTextRun>>();

function snapshotRun(snapshot: NormalizedTextSnapshot, runId: string): MatchableTextRun | undefined {
  let runsById = runsByIdOfSnapshot.get(snapshot);
  if (!runsById) {
    runsById = new Map();
    for (const run of snapshot.matchableRuns) {
      if (!runsById.has(run.id)) {
        runsById.set(run.id, run);
      }
    }
    runsByIdOfSnapshot.set(snapshot, runsById);
  }
  return runsById.get(runId);
}

function termOwnsSpanText(
  snapshot: NormalizedTextSnapshot,
  span: CommittedTermSpan,
  term: Element,
): boolean {
  const run = snapshotRun(snapshot, span.runId);
  if (!run) {
    return false;
  }

  const absoluteStart = run.start + span.start;
  const absoluteEnd = run.start + span.end;
  if (absoluteStart >= absoluteEnd) {
    return false;
  }

  const touched = runSegmentsTouching(snapshot.segments, run.segmentIndexes, absoluteStart, absoluteEnd);
  if (touched.length === 0) {
    return false;
  }

  return touched.every((segmentIndex) => {
    const segment = snapshot.segments[segmentIndex];
    const textNode = segment.locator?.kind === 'text-node' ? segment.locator.node : undefined;
    return Boolean(textNode && textNode.isConnected && term.contains(textNode));
  });
}

function absoluteSpanRange(
  snapshot: NormalizedTextSnapshot,
  span: CommittedTermSpan,
): { start: number; end: number } | undefined {
  const run = snapshotRun(snapshot, span.runId);
  if (!run) {
    return undefined;
  }
  return {
    start: run.start + span.start,
    end: run.start + span.end,
  };
}
