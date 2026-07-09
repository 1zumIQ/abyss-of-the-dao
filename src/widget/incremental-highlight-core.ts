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
  const unstable = args.capabilities.unstableSuffixLength;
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
    const rematchStart = Math.max(0, previousRun.text.length - unstable);
    if (span.end <= rematchStart) {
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
    const previousRun = args.previous.lastSnapshot.matchableRuns[runIndex];
    const fullText = nextRun.text;
    const stableEnd = Math.max(0, fullText.length - unstable);
    stableBoundaries[nextRun.id] = stableEnd;

    const rematchStart = previousRun
      ? Math.max(0, previousRun.text.length - unstable)
      : 0;

    const budget = Math.max(0, args.maxMatches - nextSpans.length);
    if (budget > 0 && rematchStart < fullText.length) {
      const rematchText = fullText.slice(rematchStart);
      const matches = args.matcher.findMatches(rematchText, { maxMatches: budget });
      for (const match of matches) {
        const start = rematchStart + match.start;
        const end = rematchStart + match.end;
        if (end > stableEnd) {
          continue;
        }
        if (nextSpans.some((span) => span.runId === nextRun.id && rangesOverlap(span.start, span.end, start, end))) {
          continue;
        }
        nextSpans.push(matchToSpan(nextRun.id, match, rematchStart));
      }
    }

    if (stableEnd < fullText.length) {
      pendingTail = {
        runId: nextRun.id,
        start: stableEnd,
        text: fullText.slice(stableEnd),
      };
    }
  }

  nextSpans.sort(compareSpans);

  const state: HighlightMessageState = {
    messageId: args.messageId,
    streamingActive: true,
    lastSnapshot: args.summary,
    committedSpans: nextSpans,
    pendingTail,
    lastStableBoundaryByRunId: stableBoundaries,
    lastAppliedVersionToken: args.previous.lastAppliedVersionToken,
    lastFallbackReason: args.previous.lastFallbackReason,
  };

  return {
    state,
    spans: nextSpans,
    needsApply: computeNeedsApply(args.previous, state, nextSpans, 'incremental-append'),
    reason: 'incremental-append',
  };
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

  for (const run of args.snapshot.matchableRuns) {
    const stableEnd = args.commitUnstable
      ? run.text.length
      : Math.max(0, run.text.length - unstable);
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
  if (reason === 'final-flush' || reason === 'reconcile' || reason === 'dom-drift-reapply') {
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
