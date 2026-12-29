import type { CommittedTermSpan } from './incremental-core';
import type {
  MatchableTextRun,
  NormalizedTextSegment,
  NormalizedTextSnapshot,
} from './normalized-text-snapshot';
import { firstSegmentEndingFrom, runSegmentsTouching } from './segment-search';

export type HighlightSpanPlan = {
  span: CommittedTermSpan;
  run: MatchableTextRun;
  absoluteStart: number;
  absoluteEnd: number;
};

type SpanPlanResult =
  | { status: 'ok'; plans: HighlightSpanPlan[] }
  | { status: 'fallback-needed'; reason: string };

type SpanRangeResult =
  | { status: 'ok'; range: Range }
  | { status: 'semantic-cross'; reason: string }
  | { status: 'missing'; reason: string };

/**
 * Validate committed spans once and bind them to their normalized text runs.
 * Both DOM hydration and paint-only streaming highlights consume this plan.
 */
export function planHighlightSpans(
  snapshot: NormalizedTextSnapshot,
  spans: readonly CommittedTermSpan[],
): SpanPlanResult {
  const runsById = new Map(snapshot.matchableRuns.map((run) => [run.id, run]));
  const plans: HighlightSpanPlan[] = [];

  for (const span of spans) {
    const run = runsById.get(span.runId);
    if (!run) {
      return { status: 'fallback-needed', reason: 'missing-run' };
    }
    if (span.start < 0 || span.end > run.text.length || span.start >= span.end) {
      return { status: 'fallback-needed', reason: 'invalid-span-range' };
    }
    if (run.text.slice(span.start, span.end) !== span.text) {
      return { status: 'fallback-needed', reason: 'span-text-mismatch' };
    }

    plans.push({
      span,
      run,
      absoluteStart: run.start + span.start,
      absoluteEnd: run.start + span.end,
    });
  }

  return { status: 'ok', plans };
}

/** A streaming painter can lend an existing Range. Its live endpoints
 * may have moved even if the host replaced a node with identical text. */
export function resolveHighlightSpanRange(
  snapshot: NormalizedTextSnapshot,
  plan: HighlightSpanPlan,
  previous?: Range,
): SpanRangeResult {
  const startPoint = pointAtAggregateOffset(snapshot, plan.absoluteStart, 'start');
  const endPoint = pointAtAggregateOffset(snapshot, plan.absoluteEnd, 'end');
  if (!startPoint || !endPoint) {
    return { status: 'missing', reason: 'offset-unmapped' };
  }

  const touched = runSegmentsTouching(
    snapshot.segments,
    plan.run.segmentIndexes,
    plan.absoluteStart,
    plan.absoluteEnd,
  );
  for (let index = 1; index < touched.length; index += 1) {
    const previous = snapshot.segments[touched[index - 1]];
    const current = snapshot.segments[touched[index]];
    if (previous.boundaryAfter !== 'transparent' || current.boundaryBefore !== 'transparent') {
      return { status: 'semantic-cross', reason: 'semantic-boundary-inside-span' };
    }
  }

  if (!startPoint.node.isConnected || !endPoint.node.isConnected) {
    return { status: 'missing', reason: 'stale-locator' };
  }

  const range = previous ?? startPoint.node.ownerDocument.createRange();
  try {
    if (range.startContainer !== startPoint.node || range.startOffset !== startPoint.offset) {
      range.setStart(startPoint.node, startPoint.offset);
    }
    if (range.endContainer !== endPoint.node || range.endOffset !== endPoint.offset) {
      range.setEnd(endPoint.node, endPoint.offset);
    }
  } catch {
    return { status: 'missing', reason: 'range-set-failed' };
  }

  return range.collapsed
    ? { status: 'missing', reason: 'collapsed-range' }
    : { status: 'ok', range };
}

function pointAtAggregateOffset(
  snapshot: NormalizedTextSnapshot,
  absoluteOffset: number,
  bias: 'start' | 'end',
): { node: Text; offset: number } | undefined {
  if (absoluteOffset < 0 || absoluteOffset > snapshot.aggregateText.length) {
    return undefined;
  }

  // Segments ending before the offset never hold it; from the first that
  // reaches it, the scan ends at the first segment starting after it.
  for (
    let index = firstSegmentEndingFrom(snapshot.segments, absoluteOffset);
    index < snapshot.segments.length;
    index += 1
  ) {
    const segment = snapshot.segments[index];
    if (absoluteOffset < segment.start) {
      break;
    }
    if (absoluteOffset > segment.end) {
      continue;
    }
    if (absoluteOffset === segment.end && bias === 'start' && segment.end !== snapshot.aggregateText.length) {
      continue;
    }
    if (absoluteOffset === segment.start && bias === 'end' && segment.start !== 0 && absoluteOffset !== segment.end) {
      const previous = findPreviousSegment(snapshot.segments, index);
      if (previous?.locator?.kind === 'text-node') {
        return {
          node: previous.locator.node,
          offset: previous.locator.node.nodeValue?.length ?? previous.text.length,
        };
      }
    }

    if (segment.locator?.kind !== 'text-node') {
      return undefined;
    }
    const localOffset = absoluteOffset - segment.start;
    const nodeLength = segment.locator.node.nodeValue?.length ?? 0;
    if (localOffset > nodeLength) {
      return undefined;
    }
    return { node: segment.locator.node, offset: localOffset };
  }

  if (absoluteOffset === snapshot.aggregateText.length && snapshot.segments.length > 0) {
    const last = snapshot.segments[snapshot.segments.length - 1];
    if (last.locator?.kind === 'text-node') {
      return {
        node: last.locator.node,
        offset: last.locator.node.nodeValue?.length ?? last.text.length,
      };
    }
  }

  return undefined;
}

function findPreviousSegment(
  segments: readonly NormalizedTextSegment[],
  currentIndex: number,
): NormalizedTextSegment | undefined {
  const current = segments[currentIndex];
  for (let index = currentIndex - 1; index >= 0; index -= 1) {
    if (segments[index].end <= current.start) {
      return segments[index];
    }
  }
  return undefined;
}
