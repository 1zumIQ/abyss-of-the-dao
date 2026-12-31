import type {
  MatchableTextRun,
  NormalizedTextSnapshot,
} from './normalized-text-snapshot';
import type { TermMatch, TermMatcher, TermMatcherCapabilities } from './term-matcher';

type SnapshotSummary = {
  aggregateText: string;
  matchableRuns: Array<Pick<MatchableTextRun, 'id' | 'start' | 'end' | 'text'>>;
};

export type CommittedTermSpan = {
  runId: string;
  /** Run-local start offset. */
  start: number;
  /** Run-local end offset. */
  end: number;
  text: string;
  recordId: string;
  candidateIds?: string[];
};

export type HighlightMessageState = {
  messageId: number;
  streamingActive: boolean;
  lastSnapshot: SnapshotSummary;
  committedSpans: CommittedTermSpan[];
};

export type HighlightAdvanceMode = 'streaming' | 'reconcile' | 'final-flush';

type HighlightAdvanceInput = {
  messageId: number;
  previous?: HighlightMessageState;
  snapshot: NormalizedTextSnapshot;
  matcher: Pick<TermMatcher, 'findMatches' | 'capabilities'>;
  mode: HighlightAdvanceMode;
  maxMatches: number;
};

type HighlightAdvanceResult = {
  state: HighlightMessageState;
  spans: CommittedTermSpan[];
};

/**
 * Pure host-agnostic incremental highlight state machine.
 * Operates only on normalized snapshots and matcher output — never on live DOM.
 */
export function advanceHighlightState(input: HighlightAdvanceInput): HighlightAdvanceResult {
  const { messageId, previous, snapshot, matcher, mode, maxMatches } = input;
  const capabilities = matcher.capabilities;
  const summary = toSnapshotSummary(snapshot);

  // Tail-only final flush only when pure-append (or equal text/runs) holds.
  // Same aggregate + same run *count* alone is not enough: re-partitioned runs
  // can keep stale run-local offsets — fall through to fullReconcile.
  if (
    mode === 'final-flush'
    && previous
    && detectPureAppend(previous.lastSnapshot, summary)
  ) {
    return tailOnlyFinalFlush({
      messageId,
      previous,
      summary,
      matcher,
      maxMatches,
      capabilities,
    });
  }

  const canIncrement = Boolean(
    previous
    && previous.streamingActive
    && mode === 'streaming'
    && detectPureAppend(previous.lastSnapshot, summary),
  );

  if (!canIncrement) {
    return fullReconcile({
      messageId,
      snapshot,
      summary,
      matcher,
      mode,
      maxMatches,
      capabilities,
    });
  }

  return incrementalAppend({
    messageId,
    previous: previous!,
    summary,
    matcher,
    maxMatches,
    capabilities,
  });
}

function fullReconcile(args: {
  messageId: number;
  snapshot: NormalizedTextSnapshot;
  summary: SnapshotSummary;
  matcher: Pick<TermMatcher, 'findMatches' | 'capabilities'>;
  mode: HighlightAdvanceMode;
  maxMatches: number;
  capabilities: TermMatcherCapabilities;
}): HighlightAdvanceResult {
  const streamingActive = args.mode === 'streaming';
  const spans = matchSnapshot({
    snapshot: args.snapshot,
    matcher: args.matcher,
    maxMatches: args.maxMatches,
    capabilities: args.capabilities,
    commitUnstable: !streamingActive,
  });

  const state: HighlightMessageState = {
    messageId: args.messageId,
    streamingActive,
    lastSnapshot: args.summary,
    committedSpans: spans,
  };

  return { state, spans };
}

function incrementalAppend(args: {
  messageId: number;
  previous: HighlightMessageState;
  summary: SnapshotSummary;
  matcher: Pick<TermMatcher, 'findMatches' | 'capabilities'>;
  maxMatches: number;
  capabilities: TermMatcherCapabilities;
}): HighlightAdvanceResult {
  const spans = rematchFromUnstableSuffix({
    previous: args.previous,
    summary: args.summary,
    matcher: args.matcher,
    maxMatches: args.maxMatches,
    capabilities: args.capabilities,
    commitUnstable: false,
  });

  const state: HighlightMessageState = {
    messageId: args.messageId,
    streamingActive: true,
    lastSnapshot: args.summary,
    committedSpans: spans,
  };

  return { state, spans };
}

/**
 * Final-flush rematch confined to the unstable suffix of the previous stream state.
 * Retains stable committed spans; commits matches that extend into the former tail.
 */
function tailOnlyFinalFlush(args: {
  messageId: number;
  previous: HighlightMessageState;
  summary: SnapshotSummary;
  matcher: Pick<TermMatcher, 'findMatches' | 'capabilities'>;
  maxMatches: number;
  capabilities: TermMatcherCapabilities;
}): HighlightAdvanceResult {
  const spans = rematchFromUnstableSuffix({
    previous: args.previous,
    summary: args.summary,
    matcher: args.matcher,
    maxMatches: args.maxMatches,
    capabilities: args.capabilities,
    commitUnstable: true,
  });

  const state: HighlightMessageState = {
    messageId: args.messageId,
    streamingActive: false,
    lastSnapshot: args.summary,
    committedSpans: spans,
  };

  return { state, spans };
}

function rematchFromUnstableSuffix(args: {
  previous: HighlightMessageState;
  summary: SnapshotSummary;
  matcher: Pick<TermMatcher, 'findMatches' | 'capabilities'>;
  maxMatches: number;
  capabilities: TermMatcherCapabilities;
  /** When true, accept matches that extend into the former unstable tail (final flush). */
  commitUnstable: boolean;
}): CommittedTermSpan[] {
  const unstable = args.capabilities.unstableSuffixLength;
  const maxTermLength = args.capabilities.maxTermLength;
  const terminalRunIndex = args.summary.matchableRuns.length - 1;
  // Pure right-append can only extend the terminal matchable run. Earlier
  // runs are closed by a semantic/forced boundary and stay fully stable.
  const retainBeforeByRun = args.summary.matchableRuns.map((_, runIndex) => {
    const previousRun = args.previous.lastSnapshot.matchableRuns[runIndex];
    if (!previousRun) {
      return 0;
    }
    return runIndex === terminalRunIndex
      ? computeRetainBefore(previousRun.text.length, unstable)
      : previousRun.text.length;
  });
  const retained: CommittedTermSpan[] = [];
  const previousRunIndexById = new Map(args.previous.lastSnapshot.matchableRuns.map((run, index) => [run.id, index]));
  // The end of the last retained span of each run, where the full scan has
  // just accepted a span and holds no pending candidate.
  const retainedEndByRunId = new Map<string, number>();

  for (const span of args.previous.committedSpans) {
    const runIndex = previousRunIndexById.get(span.runId);
    if (runIndex === undefined) {
      continue;
    }
    const previousRun = args.previous.lastSnapshot.matchableRuns[runIndex];
    const nextRun = args.summary.matchableRuns[runIndex];
    if (!nextRun || !previousRun) {
      continue;
    }
    // Closed runs retain every committed span. The terminal run retains spans
    // before its old unstable boundary; the rematch below starts after them.
    const retainBefore = retainBeforeByRun[runIndex] ?? 0;
    if (span.end <= retainBefore) {
      retained.push({
        ...span,
        runId: nextRun.id,
      });
      retainedEndByRunId.set(nextRun.id, Math.max(retainedEndByRunId.get(nextRun.id) ?? 0, span.end));
    }
  }

  const nextSpans = [...retained];

  for (let runIndex = 0; runIndex < args.summary.matchableRuns.length; runIndex += 1) {
    const nextRun = args.summary.matchableRuns[runIndex];
    const fullText = nextRun.text;
    const stableEnd = computeStableEnd({
      runIndex,
      runCount: args.summary.matchableRuns.length,
      runLength: fullText.length,
      unstableSuffixLength: unstable,
      commitUnstable: args.commitUnstable,
    });

    const retainBefore = retainBeforeByRun[runIndex] ?? 0;
    const searchFrom = runIndex === terminalRunIndex
      ? computeSearchFrom(retainBefore, maxTermLength, retainedEndByRunId.get(nextRun.id) ?? 0)
      : retainBefore;

    const budget = Math.max(0, args.maxMatches - nextSpans.length);
    if (budget > 0 && searchFrom < fullText.length) {
      // Every retained span ends at or before `searchFrom`, so no match found
      // here repeats or overlaps one.
      const matches = args.matcher.findMatches(fullText.slice(searchFrom), { maxMatches: budget });
      for (const match of matches) {
        if (!args.commitUnstable && searchFrom + match.end > stableEnd) {
          continue;
        }
        nextSpans.push(matchToSpan(nextRun.id, match, searchFrom));
      }
    }
  }

  nextSpans.sort(compareSpans);
  return nextSpans;
}

/** Unexpanded stable boundary: previousLen - unstable. Used for retention only. */
function computeRetainBefore(previousRunLength: number, unstable: number): number {
  return Math.max(0, previousRunLength - unstable);
}

/**
 * Where the terminal run's rematch starts. A fresh scan finds what the full
 * scan finds only from a position the full scan reaches with no candidate
 * pending, and every span the full scan accepts before that position must be
 * retained. Under `longest-non-overlap` an overlapping candidate replaces the
 * pending one only when strictly longer, so such positions are:
 * - the end of the last retained span, where the full scan accepted it; and
 * - any position up to the first candidate after that. Its cluster's accepted
 *   span ends past `retainBefore`, or it would be retained, so that span
 *   starts at least `retainBefore + 1 - maxTermLength`, and the shorter
 *   candidates it replaced reach back at most `1 + 2 + … + (maxTermLength - 2)`
 *   further: `maxTermLength * (maxTermLength - 1) / 2` before `retainBefore`.
 * Both need `unstableSuffixLength >= maxTermLength - 1`, which keeps every
 * candidate starting before a retained end final.
 */
function computeSearchFrom(
  retainBefore: number,
  maxTermLength: number,
  retainedEnd: number,
): number {
  const clusterReach = maxTermLength > 1 ? (maxTermLength * (maxTermLength - 1)) / 2 : 0;
  return Math.max(0, retainedEnd, retainBefore - clusterReach);
}

function matchSnapshot(args: {
  snapshot: NormalizedTextSnapshot;
  matcher: Pick<TermMatcher, 'findMatches'>;
  maxMatches: number;
  capabilities: TermMatcherCapabilities;
  commitUnstable: boolean;
}): CommittedTermSpan[] {
  const spans: CommittedTermSpan[] = [];
  const unstable = args.capabilities.unstableSuffixLength;

  for (let runIndex = 0; runIndex < args.snapshot.matchableRuns.length; runIndex += 1) {
    const run = args.snapshot.matchableRuns[runIndex];
    const stableEnd = computeStableEnd({
      runIndex,
      runCount: args.snapshot.matchableRuns.length,
      runLength: run.text.length,
      unstableSuffixLength: unstable,
      commitUnstable: args.commitUnstable,
    });

    const remaining = args.maxMatches - spans.length;
    if (remaining > 0 && run.text) {
      const matches = args.matcher.findMatches(run.text, { maxMatches: remaining });
      for (const match of matches) {
        if (!args.commitUnstable && match.end > stableEnd) {
          continue;
        }
        spans.push(matchToSpan(run.id, match, 0));
      }
    }
  }

  return spans;
}

function computeStableEnd(args: {
  runIndex: number;
  runCount: number;
  runLength: number;
  unstableSuffixLength: number;
  commitUnstable: boolean;
}): number {
  if (args.commitUnstable || args.runIndex < args.runCount - 1) {
    return args.runLength;
  }
  return Math.max(0, args.runLength - args.unstableSuffixLength);
}

function detectPureAppend(
  previous: SnapshotSummary,
  next: SnapshotSummary,
): boolean {
  if (next.matchableRuns.length !== previous.matchableRuns.length) {
    return false;
  }
  if (!next.aggregateText.startsWith(previous.aggregateText)) {
    return false;
  }

  for (let index = 0; index < previous.matchableRuns.length; index += 1) {
    const prevRun = previous.matchableRuns[index];
    const nextRun = next.matchableRuns[index];
    if (index < previous.matchableRuns.length - 1) {
      if (prevRun.text !== nextRun.text) {
        return false;
      }
      continue;
    }
    if (!nextRun.text.startsWith(prevRun.text)) {
      return false;
    }
  }

  return true;
}

function matchToSpan(runId: string, match: TermMatch, baseOffset: number): CommittedTermSpan {
  return {
    runId,
    start: baseOffset + match.start,
    end: baseOffset + match.end,
    text: match.text,
    recordId: match.primary.id,
    candidateIds: match.candidates.length > 1
      ? match.candidates.map((record) => record.id)
      : undefined,
  };
}

function toSnapshotSummary(snapshot: NormalizedTextSnapshot): SnapshotSummary {
  return {
    aggregateText: snapshot.aggregateText,
    matchableRuns: snapshot.matchableRuns.map((run) => ({
      id: run.id,
      start: run.start,
      end: run.end,
      text: run.text,
    })),
  };
}

export function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/** `String.prototype.localeCompare` without arguments compares with the default locale's collator. */
const DEFAULT_COLLATOR = new Intl.Collator();

function compareSpans(a: CommittedTermSpan, b: CommittedTermSpan): number {
  if (a.runId !== b.runId) {
    return DEFAULT_COLLATOR.compare(a.runId, b.runId);
  }
  return a.start - b.start || a.end - b.end;
}
