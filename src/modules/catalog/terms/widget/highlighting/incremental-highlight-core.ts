import type {
  MatchableTextRun,
  NormalizedTextSnapshot,
} from './normalized-text-snapshot';
import type { TermMatch, TermMatcher, TermMatcherCapabilities } from './term-matcher';

export type SnapshotSummary = {
  aggregateText: string;
  matchableRuns: Array<Pick<MatchableTextRun, 'id' | 'start' | 'end' | 'text'>>;
  versionToken: string;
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

export type PendingTail = {
  runId: string;
  /** Run-local start of the unstable suffix. */
  start: number;
  text: string;
};

export type StreamingMessageState = {
  messageId: number;
  streamingActive: boolean;
  lastSnapshot: SnapshotSummary;
  committedSpans: CommittedTermSpan[];
  pendingTail?: PendingTail;
  lastStableBoundaryByRunId: Record<string, number>;
  /** Latest snapshot committed to either CSS paint or hydrated interactive DOM. */
  lastAppliedVersionToken?: string;
  lastFallbackReason?: string;
  lastSkipReason?: string;
};

export type HighlightMessageState = StreamingMessageState;

export type HighlightAdvanceMode = 'streaming' | 'reconcile' | 'final-flush';

export type HighlightAdvanceInput = {
  messageId: number;
  previous?: HighlightMessageState;
  snapshot: NormalizedTextSnapshot;
  matcher: Pick<TermMatcher, 'findMatches' | 'capabilities'>;
  mode: HighlightAdvanceMode;
  maxMatches: number;
};

export type HighlightAdvanceResult = {
  state: HighlightMessageState;
  spans: CommittedTermSpan[];
  /** True when DOM should be rewritten for the new span set / version. */
  needsApply: boolean;
  reason: string;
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
    const reason = resolveReconcileReason(mode, previous, summary);
    return fullReconcile({
      messageId,
      previous,
      snapshot,
      summary,
      matcher,
      mode,
      maxMatches,
      capabilities,
      reason,
    });
  }

  return incrementalAppend({
    messageId,
    previous: previous!,
    snapshot,
    summary,
    matcher,
    maxMatches,
    capabilities,
  });
}

export function markHighlightApplied(
  state: HighlightMessageState,
  versionToken: string,
): HighlightMessageState {
  return {
    ...state,
    lastAppliedVersionToken: versionToken,
  };
}

function resolveReconcileReason(
  mode: HighlightAdvanceMode,
  previous: HighlightMessageState | undefined,
  summary: SnapshotSummary,
): string {
  if (!previous) {
    return 'initial';
  }
  if (mode === 'final-flush') {
    return 'final-flush';
  }
  if (mode === 'reconcile') {
    return 'reconcile';
  }
  if (!previous.streamingActive) {
    return 'streaming-start';
  }
  if (previous.lastSnapshot.aggregateText === summary.aggregateText
    && previous.lastSnapshot.versionToken !== summary.versionToken) {
    return 'dom-drift-reapply';
  }
  if (!summary.aggregateText.startsWith(previous.lastSnapshot.aggregateText)
    || previous.lastSnapshot.aggregateText.length > summary.aggregateText.length) {
    return 'non-pure-append';
  }
  if (previous.lastSnapshot.matchableRuns.length !== summary.matchableRuns.length) {
    return 'run-structure-changed';
  }
  return 'non-pure-append';
}

function fullReconcile(args: {
  messageId: number;
  previous?: HighlightMessageState;
  snapshot: NormalizedTextSnapshot;
  summary: SnapshotSummary;
  matcher: Pick<TermMatcher, 'findMatches' | 'capabilities'>;
  mode: HighlightAdvanceMode;
  maxMatches: number;
  capabilities: TermMatcherCapabilities;
  reason: string;
}): HighlightAdvanceResult {
  const streamingActive = args.mode === 'streaming';
  const commitUnstable = args.mode === 'reconcile' || args.mode === 'final-flush';

  const { spans, pendingTail, stableBoundaries } = matchSnapshot({
    snapshot: args.snapshot,
    matcher: args.matcher,
    maxMatches: args.maxMatches,
    capabilities: args.capabilities,
    commitUnstable,
  });

  const state: HighlightMessageState = {
    messageId: args.messageId,
    streamingActive: streamingActive,
    lastSnapshot: args.summary,
    committedSpans: spans,
    pendingTail: commitUnstable ? undefined : pendingTail,
    lastStableBoundaryByRunId: stableBoundaries,
    lastAppliedVersionToken: args.previous?.lastAppliedVersionToken,
    lastFallbackReason: isFallbackReason(args.reason) ? args.reason : args.previous?.lastFallbackReason,
    lastSkipReason: undefined,
  };

  if (args.mode === 'final-flush') {
    state.streamingActive = false;
    state.pendingTail = undefined;
  }

  const needsApply = computeNeedsApply(args.previous, state, spans, args.reason);

  return {
    state,
    spans,
    needsApply,
    reason: args.reason,
  };
}

function incrementalAppend(args: {
  messageId: number;
  previous: HighlightMessageState;
  snapshot: NormalizedTextSnapshot;
  summary: SnapshotSummary;
  matcher: Pick<TermMatcher, 'findMatches' | 'capabilities'>;
  maxMatches: number;
  capabilities: TermMatcherCapabilities;
}): HighlightAdvanceResult {
  const { spans, stableBoundaries, pendingTail } = rematchFromUnstableSuffix({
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
    pendingTail,
    lastStableBoundaryByRunId: stableBoundaries,
    lastAppliedVersionToken: args.previous.lastAppliedVersionToken,
    lastFallbackReason: args.previous.lastFallbackReason,
  };

  return {
    state,
    spans,
    needsApply: computeNeedsApply(args.previous, state, spans, 'incremental-append'),
    reason: 'incremental-append',
  };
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
  const { spans, stableBoundaries } = rematchFromUnstableSuffix({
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
    pendingTail: undefined,
    lastStableBoundaryByRunId: stableBoundaries,
    lastAppliedVersionToken: args.previous.lastAppliedVersionToken,
    lastFallbackReason: args.previous.lastFallbackReason,
  };

  return {
    state,
    spans,
    needsApply: computeNeedsApply(args.previous, state, spans, 'final-flush'),
    reason: 'final-flush',
  };
}

function rematchFromUnstableSuffix(args: {
  previous: HighlightMessageState;
  summary: SnapshotSummary;
  matcher: Pick<TermMatcher, 'findMatches' | 'capabilities'>;
  maxMatches: number;
  capabilities: TermMatcherCapabilities;
  /** When true, accept matches that extend into the former unstable tail (final flush). */
  commitUnstable: boolean;
}): {
  spans: CommittedTermSpan[];
  stableBoundaries: Record<string, number>;
  pendingTail?: PendingTail;
} {
  const unstable = args.capabilities.unstableSuffixLength;
  const maxTermLength = args.capabilities.maxTermLength;
  const searchFromByRun = args.summary.matchableRuns.map((_, runIndex) => {
    const previousRun = args.previous.lastSnapshot.matchableRuns[runIndex];
    if (!previousRun) {
      return 0;
    }

    // Pure right-append can only extend the terminal matchable run. Earlier
    // runs are closed by a semantic/forced boundary and stay fully stable.
    return runIndex === args.summary.matchableRuns.length - 1
      ? computeSearchFrom(previousRun.text.length, unstable, maxTermLength)
      : previousRun.text.length;
  });
  const retainBeforeByRun = args.summary.matchableRuns.map((_, runIndex) => {
    const previousRun = args.previous.lastSnapshot.matchableRuns[runIndex];
    if (!previousRun) {
      return 0;
    }
    return runIndex === args.summary.matchableRuns.length - 1
      ? computeRetainBefore(previousRun.text.length, unstable)
      : previousRun.text.length;
  });
  const retained: CommittedTermSpan[] = [];

  for (const span of args.previous.committedSpans) {
    const runIndex = args.previous.lastSnapshot.matchableRuns.findIndex((run) => run.id === span.runId);
    if (runIndex < 0) {
      continue;
    }
    const previousRun = args.previous.lastSnapshot.matchableRuns[runIndex];
    const nextRun = args.summary.matchableRuns[runIndex];
    if (!nextRun || !previousRun) {
      continue;
    }
    // Closed runs retain every committed span. The terminal run retains spans
    // before its old unstable boundary; the overlap search may see some of
    // these again, so matching below reserves duplicate allowance for them.
    const retainBefore = retainBeforeByRun[runIndex] ?? 0;
    if (span.end <= retainBefore) {
      retained.push({
        ...span,
        runId: nextRun.id,
      });
    }
  }

  const nextSpans = [...retained];
  const stableBoundaries: Record<string, number> = {};
  let pendingTail: PendingTail | undefined;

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
    stableBoundaries[nextRun.id] = stableEnd;

    const searchFrom = searchFromByRun[runIndex] ?? 0;

    const budget = Math.max(0, args.maxMatches - nextSpans.length);
    if (budget > 0 && searchFrom < fullText.length) {
      const rematchText = fullText.slice(searchFrom);
      const duplicateAllowance = nextSpans.filter((span) => (
        span.runId === nextRun.id && span.start >= searchFrom
      )).length;
      const matches = args.matcher.findMatches(rematchText, {
        maxMatches: budget + duplicateAllowance,
      });
      for (const match of matches) {
        const start = searchFrom + match.start;
        const end = searchFrom + match.end;
        if (!args.commitUnstable && end > stableEnd) {
          continue;
        }
        if (nextSpans.some((span) => span.runId === nextRun.id && rangesOverlap(span.start, span.end, start, end))) {
          continue;
        }
        nextSpans.push(matchToSpan(nextRun.id, match, searchFrom));
        if (nextSpans.length >= args.maxMatches) {
          break;
        }
      }
    }

    if (!args.commitUnstable && stableEnd < fullText.length) {
      pendingTail = {
        runId: nextRun.id,
        start: stableEnd,
        text: fullText.slice(stableEnd),
      };
    }
  }

  nextSpans.sort(compareSpans);
  return { spans: nextSpans, stableBoundaries, pendingTail };
}

/** Unexpanded stable boundary: previousLen - unstable. Used for retention only. */
function computeRetainBefore(previousRunLength: number, unstable: number): number {
  return Math.max(0, previousRunLength - unstable);
}

/**
 * Rematch search start: retainBefore expanded left by (maxTermLength - 1) so
 * matches that end in the unstable/promote zone but start earlier are found.
 * Used for both streaming incremental append and tail-only final-flush.
 */
function computeSearchFrom(
  previousRunLength: number,
  unstable: number,
  maxTermLength: number,
): number {
  const retainBefore = computeRetainBefore(previousRunLength, unstable);
  const expand = Math.max(0, maxTermLength > 0 ? maxTermLength - 1 : unstable);
  return Math.max(0, retainBefore - expand);
}

function matchSnapshot(args: {
  snapshot: NormalizedTextSnapshot;
  matcher: Pick<TermMatcher, 'findMatches'>;
  maxMatches: number;
  capabilities: TermMatcherCapabilities;
  commitUnstable: boolean;
}): {
  spans: CommittedTermSpan[];
  pendingTail?: PendingTail;
  stableBoundaries: Record<string, number>;
} {
  const spans: CommittedTermSpan[] = [];
  const stableBoundaries: Record<string, number> = {};
  let pendingTail: PendingTail | undefined;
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
    stableBoundaries[run.id] = stableEnd;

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

    if (!args.commitUnstable && stableEnd < run.text.length) {
      pendingTail = {
        runId: run.id,
        start: stableEnd,
        text: run.text.slice(stableEnd),
      };
    }
  }

  return { spans, pendingTail, stableBoundaries };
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

function computeNeedsApply(
  previous: HighlightMessageState | undefined,
  next: HighlightMessageState,
  spans: readonly CommittedTermSpan[],
  reason: string,
): boolean {
  if (!previous) {
    // Empty initial message: no spans → nothing to write (avoid unwrap-only no-op thrash).
    return spans.length > 0;
  }
  if (!committedSpansEqual(previous.committedSpans, spans)) {
    return true;
  }
  if (reason === 'incremental-append') {
    return false;
  }
  if (previous.lastAppliedVersionToken !== next.lastSnapshot.versionToken) {
    return true;
  }
  // final-flush: only needs apply when the committed set actually changed
  // (tail resolution). Equal spans → controller DOM proof is the durable gate.
  if (reason === 'reconcile' || reason === 'dom-drift-reapply') {
    return true;
  }
  return false;
}

function isFallbackReason(reason: string): boolean {
  return reason === 'non-pure-append'
    || reason === 'run-structure-changed'
    || reason === 'reconcile';
}

function matchToSpan(runId: string, match: TermMatch, baseOffset: number): CommittedTermSpan {
  return {
    runId,
    start: baseOffset + match.start,
    end: baseOffset + match.end,
    text: match.text,
    recordId: match.recordId,
    candidateIds: match.records.length > 1
      ? match.records.map((record) => record.id)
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
    versionToken: snapshot.versionToken,
  };
}

function committedSpansEqual(
  left: readonly CommittedTermSpan[],
  right: readonly CommittedTermSpan[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  for (let index = 0; index < left.length; index += 1) {
    const a = left[index];
    const b = right[index];
    if (
      a.runId !== b.runId
      || a.start !== b.start
      || a.end !== b.end
      || a.text !== b.text
      || a.recordId !== b.recordId
    ) {
      return false;
    }
  }
  return true;
}

function rangesOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function compareSpans(a: CommittedTermSpan, b: CommittedTermSpan): number {
  if (a.runId !== b.runId) {
    return a.runId.localeCompare(b.runId);
  }
  return a.start - b.start || a.end - b.end;
}
