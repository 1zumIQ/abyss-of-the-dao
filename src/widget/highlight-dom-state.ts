import {
  collectWidgetTerms,
  TERM_ID_ATTRIBUTE,
  WIDGET_ID_ATTRIBUTE,
} from './highlight-dom-applier';
import type { CommittedTermSpan } from './incremental-highlight-core';
import type { MatchableTextRun, NormalizedTextSnapshot } from './normalized-text-snapshot';

export type HighlightDomStateOptions = {
  root: Element;
  snapshot: NormalizedTextSnapshot;
  spans: readonly CommittedTermSpan[];
  widgetId: string;
};

export function hasWidgetTerms(root: Element, widgetId: string): boolean {
  return collectWidgetTerms(root, widgetId).length > 0;
}

export function rootMatchesCommittedSpans(options: HighlightDomStateOptions): boolean {
  const terms = collectWidgetTerms(options.root, options.widgetId);
  if (terms.length !== options.spans.length) {
    return false;
  }

  const orderedSpans = orderSpansForDomComparison(options.snapshot, options.spans);
  for (let index = 0; index < orderedSpans.length; index += 1) {
    const term = terms[index];
    const span = orderedSpans[index];
    if (
      term.getAttribute(WIDGET_ID_ATTRIBUTE) !== options.widgetId
      || term.getAttribute(TERM_ID_ATTRIBUTE) !== span.recordId
      || term.textContent !== span.text
      || !termOwnsSpanText(options.snapshot, span, term)
    ) {
      return false;
    }
  }

  return true;
}

function termOwnsSpanText(
  snapshot: NormalizedTextSnapshot,
  span: CommittedTermSpan,
  term: Element,
): boolean {
  const run = snapshot.matchableRuns.find((item) => item.id === span.runId);
  if (!run) {
    return false;
  }

  const absoluteStart = run.start + span.start;
  const absoluteEnd = run.start + span.end;
  if (absoluteStart >= absoluteEnd) {
    return false;
  }

  const touched = touchedSegments(snapshot, run, absoluteStart, absoluteEnd);
  if (touched.length === 0) {
    return false;
  }

  return touched.every((segment) => {
    const textNode = segment.locator?.kind === 'text-node' ? segment.locator.node : undefined;
    return Boolean(textNode && textNode.isConnected && term.contains(textNode));
  });
}

function touchedSegments(
  snapshot: NormalizedTextSnapshot,
  run: MatchableTextRun,
  absoluteStart: number,
  absoluteEnd: number,
) {
  return run.segmentIndexes
    .map((segmentIndex) => snapshot.segments[segmentIndex])
    .filter((segment) => segment.end > absoluteStart && segment.start < absoluteEnd);
}

function orderSpansForDomComparison(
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
    return left.end - right.end;
  });
}
