import type { CommittedTermSpan } from './incremental-highlight-core';
import type {
  HighlightSafetyBudget,
  MatchableTextRun,
  NormalizedTextSnapshot,
  NormalizedTextSegment,
} from './normalized-text-snapshot';
import { DEFAULT_HIGHLIGHT_SAFETY_BUDGET } from './normalized-text-snapshot';

export const TERM_TAG = 'dao-term';
export const TERM_ID_ATTRIBUTE = 'data-term-id';
export const TERM_CANDIDATE_IDS_ATTRIBUTE = 'data-term-candidate-ids';
export const WIDGET_ID_ATTRIBUTE = 'data-dao-widget-id';

export type ApplyResult =
  | { status: 'applied'; versionToken: string; appliedSpanCount: number }
  | { status: 'reapply-needed'; reason: string }
  | { status: 'fallback-needed'; reason: string }
  | { status: 'skipped'; reason: string };

export type ApplyCommittedSpansOptions = {
  root: Element;
  snapshot: NormalizedTextSnapshot;
  spans: readonly CommittedTermSpan[];
  widgetId: string;
  budget?: Partial<HighlightSafetyBudget>;
};

/**
 * Idempotent region unwrap/reapply that preserves host HTML structure.
 * Uses DOM Range extraction so transparent wrappers (e.g. stream fade spans) stay intact.
 */
export function applyCommittedSpans(options: ApplyCommittedSpansOptions): ApplyResult {
  const budget = {
    ...DEFAULT_HIGHLIGHT_SAFETY_BUDGET,
    ...options.budget,
  };
  let operations = 0;

  // Caller may already have unwrapped; keep unwrap here for standalone/shim use.
  try {
    operations += unwrapWidgetTerms(options.root, options.widgetId, budget.maxApplyOperationsPerMessage - operations);
  } catch {
    return { status: 'fallback-needed', reason: 'unwrap-failed' };
  }

  if (operations > budget.maxApplyOperationsPerMessage) {
    return { status: 'fallback-needed', reason: 'apply-budget-exceeded' };
  }

  // Sort reverse so earlier offsets remain stable while we mutate.
  const ordered = [...options.spans].sort((left, right) => {
    if (left.runId !== right.runId) {
      return right.runId.localeCompare(left.runId);
    }
    return right.start - left.start;
  });

  let applied = 0;
  for (const span of ordered) {
    if (operations >= budget.maxApplyOperationsPerMessage) {
      return { status: 'fallback-needed', reason: 'apply-budget-exceeded' };
    }

    const run = options.snapshot.matchableRuns.find((item) => item.id === span.runId);
    if (!run) {
      return { status: 'fallback-needed', reason: 'missing-run' };
    }

    if (span.start < 0 || span.end > run.text.length || span.start >= span.end) {
      return { status: 'fallback-needed', reason: 'invalid-span-range' };
    }

    const expected = run.text.slice(span.start, span.end);
    if (expected !== span.text) {
      return { status: 'fallback-needed', reason: 'span-text-mismatch' };
    }

    const rangeResult = resolveSpanRange(options.snapshot, run, span.start, span.end);
    if (rangeResult.status !== 'ok') {
      return { status: rangeResult.status === 'semantic-cross' ? 'fallback-needed' : 'reapply-needed', reason: rangeResult.reason };
    }

    try {
      const term = wrapRangeWithTerm(rangeResult.range, {
        recordId: span.recordId,
        candidateIds: span.candidateIds,
        widgetId: options.widgetId,
      });
      if (!term) {
        return { status: 'fallback-needed', reason: 'wrap-failed' };
      }
      operations += 1;
      applied += 1;
    } catch {
      return { status: 'fallback-needed', reason: 'wrap-exception' };
    }
  }

  return {
    status: 'applied',
    versionToken: options.snapshot.versionToken,
    appliedSpanCount: applied,
  };
}

export type UnwrapOptions = {
  root: Document | DocumentFragment | Element;
  widgetId?: string;
  maxOperations?: number;
};

/**
 * Shared unwrap primitive for reapply, fallback, and uninstall.
 * Preserves light DOM children — does not flatten to a single text node.
 */
export function unwrapWidgetTerms(
  root: Document | DocumentFragment | Element,
  widgetId?: string,
  maxOperations = Number.POSITIVE_INFINITY,
): number {
  const terms = collectWidgetTerms(root, widgetId);
  let operations = 0;

  // Reverse document order so nested unwrap stays well-defined (we do not nest dao-term intentionally).
  for (let index = terms.length - 1; index >= 0; index -= 1) {
    if (operations >= maxOperations) {
      break;
    }
    unwrapTermElement(terms[index]);
    operations += 1;
  }

  return operations;
}

export function unwrapTermElement(termElement: Element): void {
  const parent = termElement.parentNode;
  if (!parent) {
    return;
  }

  const ownerDocument = termElement.ownerDocument;
  const fragment = ownerDocument.createDocumentFragment();
  while (termElement.firstChild) {
    fragment.append(termElement.firstChild);
  }
  parent.replaceChild(fragment, termElement);
}

function collectWidgetTerms(
  root: Document | DocumentFragment | Element,
  widgetId?: string,
): Element[] {
  const terms: Element[] = [];
  if (root instanceof Element && root.tagName.toLowerCase() === TERM_TAG) {
    if (!widgetId || root.getAttribute(WIDGET_ID_ATTRIBUTE) === widgetId) {
      terms.push(root);
    }
  }

  root.querySelectorAll(TERM_TAG).forEach((element) => {
    if (!widgetId || element.getAttribute(WIDGET_ID_ATTRIBUTE) === widgetId) {
      terms.push(element);
    }
  });

  return terms;
}

type RangeResolveResult =
  | { status: 'ok'; range: Range }
  | { status: 'semantic-cross'; reason: string }
  | { status: 'missing'; reason: string };

function resolveSpanRange(
  snapshot: NormalizedTextSnapshot,
  run: MatchableTextRun,
  runLocalStart: number,
  runLocalEnd: number,
): RangeResolveResult {
  const absoluteStart = run.start + runLocalStart;
  const absoluteEnd = run.start + runLocalEnd;

  const startPoint = pointAtAggregateOffset(snapshot, absoluteStart, 'start');
  const endPoint = pointAtAggregateOffset(snapshot, absoluteEnd, 'end');
  if (!startPoint || !endPoint) {
    return { status: 'missing', reason: 'offset-unmapped' };
  }

  // Spans must stay inside a single matchable run; runs already exclude semantic boundaries.
  for (const segmentIndex of run.segmentIndexes) {
    const segment = snapshot.segments[segmentIndex];
    if (!segment) {
      return { status: 'missing', reason: 'missing-segment' };
    }
    if (segment.end <= absoluteStart || segment.start >= absoluteEnd) {
      continue;
    }
    // If a non-transparent boundary sits strictly inside the span (between parts), reject.
  }

  // Verify intermediate segment joins inside the span are transparent.
  const touched = run.segmentIndexes.filter((segmentIndex) => {
    const segment = snapshot.segments[segmentIndex];
    return segment.end > absoluteStart && segment.start < absoluteEnd;
  });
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

  const range = startPoint.node.ownerDocument.createRange();
  try {
    range.setStart(startPoint.node, startPoint.offset);
    range.setEnd(endPoint.node, endPoint.offset);
  } catch {
    return { status: 'missing', reason: 'range-set-failed' };
  }

  if (range.collapsed) {
    return { status: 'missing', reason: 'collapsed-range' };
  }

  return { status: 'ok', range };
}

function pointAtAggregateOffset(
  snapshot: NormalizedTextSnapshot,
  absoluteOffset: number,
  bias: 'start' | 'end',
): { node: Text; offset: number } | undefined {
  if (absoluteOffset < 0 || absoluteOffset > snapshot.aggregateText.length) {
    return undefined;
  }

  for (const segment of snapshot.segments) {
    if (absoluteOffset < segment.start || absoluteOffset > segment.end) {
      continue;
    }
    if (absoluteOffset === segment.end && bias === 'start' && segment.end !== snapshot.aggregateText.length) {
      // Prefer the next segment's start for a non-final boundary when starting a range.
      continue;
    }
    if (absoluteOffset === segment.start && bias === 'end' && segment.start !== 0 && absoluteOffset !== segment.end) {
      // Prefer previous segment end when ending exactly on a boundary.
      const previous = findPreviousSegment(snapshot.segments, segment);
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

    const local = absoluteOffset - segment.start;
    const nodeLength = segment.locator.node.nodeValue?.length ?? 0;
    // Locator points at the live text node; if host rewrote DOM, lengths may drift.
    if (local > nodeLength) {
      return undefined;
    }
    return {
      node: segment.locator.node,
      offset: local,
    };
  }

  // End-of-text: map to last segment end.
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
  current: NormalizedTextSegment,
): NormalizedTextSegment | undefined {
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    if (segments[index].end <= current.start) {
      return segments[index];
    }
  }
  return undefined;
}

function wrapRangeWithTerm(
  range: Range,
  meta: {
    recordId: string;
    candidateIds?: string[];
    widgetId: string;
  },
): HTMLElement | undefined {
  const ownerDocument = range.startContainer.ownerDocument;
  if (!ownerDocument) {
    return undefined;
  }

  const term = ownerDocument.createElement(TERM_TAG);
  term.setAttribute(TERM_ID_ATTRIBUTE, meta.recordId);
  term.setAttribute(WIDGET_ID_ATTRIBUTE, meta.widgetId);
  if (meta.candidateIds && meta.candidateIds.length > 1) {
    term.setAttribute(TERM_CANDIDATE_IDS_ATTRIBUTE, meta.candidateIds.join('\n'));
  }

  try {
    const contents = range.extractContents();
    term.append(contents);
    range.insertNode(term);
  } catch {
    // Fallback for awkward partial selections: surround when possible.
    try {
      range.surroundContents(term);
    } catch {
      return undefined;
    }
  }

  return term;
}
