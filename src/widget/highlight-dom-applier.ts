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

type StaticPoint = { node: Node; offset: number };

/**
 * Idempotent region unwrap/reapply that preserves host HTML structure.
 * Uses DOM Range extraction so transparent wrappers (e.g. stream fade spans) stay intact.
 *
 * Atomicity contract (I3):
 * On any non-applied return after mutations began:
 *   1) root has zero widgetId-scoped dao-term descendants
 *   2) no host text remains detached from failed extractContents
 * Constructive wraps are budgeted; failure cleanup unwraps collected terms fully.
 */
export function applyCommittedSpans(options: ApplyCommittedSpansOptions): ApplyResult {
  const budget = {
    ...DEFAULT_HIGHLIGHT_SAFETY_BUDGET,
    ...options.budget,
  };
  let operations = 0;

  // Constructive unwrap of existing terms (budgeted).
  try {
    operations += unwrapWidgetTerms(
      options.root,
      options.widgetId,
      budget.maxApplyOperationsPerMessage - operations,
    );
  } catch {
    forceCleanupWidgetTerms(options.root, options.widgetId);
    return { status: 'fallback-needed', reason: 'unwrap-failed' };
  }

  // If budget prevented full unwrap, clean remaining terms and fail closed.
  if (collectWidgetTerms(options.root, options.widgetId).length > 0) {
    forceCleanupWidgetTerms(options.root, options.widgetId);
    return { status: 'fallback-needed', reason: 'apply-budget-exceeded' };
  }

  // Empty desired set: unwrap-only success.
  if (options.spans.length === 0) {
    return {
      status: 'applied',
      versionToken: options.snapshot.versionToken,
      appliedSpanCount: 0,
    };
  }

  // Reverse absolute document order so earlier offsets remain stable while we mutate.
  const ordered = [...options.spans].sort((left, right) =>
    compareSpansForApply(options.snapshot, left, right));

  let applied = 0;
  for (const span of ordered) {
    if (operations >= budget.maxApplyOperationsPerMessage) {
      forceCleanupWidgetTerms(options.root, options.widgetId);
      return { status: 'fallback-needed', reason: 'apply-budget-exceeded' };
    }

    const run = options.snapshot.matchableRuns.find((item) => item.id === span.runId);
    if (!run) {
      forceCleanupWidgetTerms(options.root, options.widgetId);
      return { status: 'fallback-needed', reason: 'missing-run' };
    }

    if (span.start < 0 || span.end > run.text.length || span.start >= span.end) {
      forceCleanupWidgetTerms(options.root, options.widgetId);
      return { status: 'fallback-needed', reason: 'invalid-span-range' };
    }

    const expected = run.text.slice(span.start, span.end);
    if (expected !== span.text) {
      forceCleanupWidgetTerms(options.root, options.widgetId);
      return { status: 'fallback-needed', reason: 'span-text-mismatch' };
    }

    const rangeResult = resolveSpanRange(options.snapshot, run, span.start, span.end);
    if (rangeResult.status !== 'ok') {
      forceCleanupWidgetTerms(options.root, options.widgetId);
      return {
        status: rangeResult.status === 'semantic-cross' ? 'fallback-needed' : 'reapply-needed',
        reason: rangeResult.reason,
      };
    }

    try {
      const term = wrapRangeWithTerm(rangeResult.range, {
        recordId: span.recordId,
        candidateIds: span.candidateIds,
        widgetId: options.widgetId,
        restoreRoot: options.root,
      });
      if (!term) {
        forceCleanupWidgetTerms(options.root, options.widgetId);
        return { status: 'fallback-needed', reason: 'wrap-failed' };
      }
      operations += 1;
      applied += 1;
    } catch {
      forceCleanupWidgetTerms(options.root, options.widgetId);
      return { status: 'fallback-needed', reason: 'wrap-exception' };
    }
  }

  return {
    status: 'applied',
    versionToken: options.snapshot.versionToken,
    appliedSpanCount: applied,
  };
}

/**
 * Sort comparator for apply: reverse absolute document order (descending).
 * Engine compareSpans is independent and remains for stable equality ordering.
 */
export function compareSpansForApply(
  snapshot: NormalizedTextSnapshot,
  left: CommittedTermSpan,
  right: CommittedTermSpan,
): number {
  const leftAbs = absoluteSpanStart(snapshot, left);
  const rightAbs = absoluteSpanStart(snapshot, right);
  if (rightAbs !== leftAbs) {
    return rightAbs - leftAbs;
  }
  return right.end - left.end;
}

function absoluteSpanStart(
  snapshot: NormalizedTextSnapshot,
  span: CommittedTermSpan,
): number {
  const run = snapshot.matchableRuns.find((item) => item.id === span.runId);
  if (!run) {
    return span.start;
  }
  return run.start + span.start;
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

/**
 * Failure-path cleanup (I3):
 * 1) Unwrap the full already-collected term list with no constructive budget break.
 * 2) Second collect+unwrap under cleanupCeiling ≤ remaining.length (finite; no open-ended walk).
 */
function forceCleanupWidgetTerms(
  root: Document | DocumentFragment | Element,
  widgetId?: string,
): void {
  const collected = collectWidgetTerms(root, widgetId);
  for (let index = collected.length - 1; index >= 0; index -= 1) {
    unwrapTermElement(collected[index]);
  }

  // Second pass under a finite ceiling if anything reappeared or was missed.
  const remaining = collectWidgetTerms(root, widgetId);
  if (remaining.length === 0) {
    return;
  }
  const cleanupCeiling = Math.max(remaining.length, 1);
  for (let index = remaining.length - 1, ops = 0; index >= 0 && ops < cleanupCeiling; index -= 1) {
    unwrapTermElement(remaining[index]);
    ops += 1;
  }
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

export function collectWidgetTerms(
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

  // Spans must not cross non-transparent joins between segments of the same run.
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
    /** Ultimate restore target so extractContents content never silently detaches. */
    restoreRoot: Element;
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

  // Capture durable restore anchors BEFORE extractContents (cloneRange alone is unsafe).
  const startAnchor = capturePoint(range.startContainer, range.startOffset);
  const endAnchor = capturePoint(range.endContainer, range.endOffset);
  const insertParent = resolveInsertParent(range.startContainer, meta.restoreRoot);
  const nextSibling = range.startContainer.nodeType === Node.TEXT_NODE
    && range.startOffset === 0
    ? range.startContainer
    : (range.startContainer.nodeType === Node.ELEMENT_NODE
      && range.startOffset < range.startContainer.childNodes.length
      ? range.startContainer.childNodes[range.startOffset] ?? null
      : range.startContainer.nextSibling);

  try {
    const contents = range.extractContents();
    try {
      term.append(contents);
      // After extractContents the live Range is collapsed at the extraction point and
      // remains a valid insert anchor. Pre-extract text nodes may be detached, so do
      // NOT re-bind insert from static start/end anchors on the success path.
      range.insertNode(term);
      return term;
    } catch {
      restoreExtractedContent({
        ownerDocument,
        startAnchor,
        endAnchor,
        insertParent,
        nextSibling,
        restoreRoot: meta.restoreRoot,
        term,
        contents,
      });
      return undefined;
    }
  } catch {
    // extract itself failed — nothing detached
    try {
      range.surroundContents(term);
      return term;
    } catch {
      return undefined;
    }
  }
}

function capturePoint(container: Node, offset: number): StaticPoint {
  return { node: container, offset };
}

function nodeLength(node: Node): number {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.nodeValue?.length ?? 0;
  }
  return node.childNodes.length;
}

function resolveInsertParent(startContainer: Node, restoreRoot: Element): Element {
  if (startContainer.nodeType === Node.ELEMENT_NODE) {
    const element = startContainer as Element;
    if (restoreRoot === element || restoreRoot.contains(element)) {
      return element;
    }
  }
  const parent = startContainer.parentElement;
  if (parent && (restoreRoot === parent || restoreRoot.contains(parent))) {
    return parent;
  }
  return restoreRoot;
}

/**
 * Restore content detached by extractContents when term insert fails.
 * Prefer pre-extract static start anchor; never silently drop the fragment (I3).
 */
function restoreExtractedContent(args: {
  ownerDocument: Document;
  startAnchor: StaticPoint;
  endAnchor: StaticPoint;
  insertParent: Element;
  nextSibling: Node | null;
  restoreRoot: Element;
  term: HTMLElement;
  contents: DocumentFragment;
}): void {
  const {
    ownerDocument,
    startAnchor,
    endAnchor,
    insertParent,
    nextSibling,
    restoreRoot,
    term,
    contents,
  } = args;

  const fragment = ownerDocument.createDocumentFragment();
  while (term.firstChild) {
    fragment.append(term.firstChild);
  }
  if (!fragment.hasChildNodes()) {
    // contents may already have been moved into term; only append if still populated.
    if (contents.hasChildNodes()) {
      fragment.append(contents);
    }
  }
  if (!fragment.hasChildNodes()) {
    return;
  }

  try {
    if (startAnchor.node.isConnected) {
      const restoreRange = ownerDocument.createRange();
      restoreRange.setStart(
        startAnchor.node,
        Math.min(startAnchor.offset, nodeLength(startAnchor.node)),
      );
      restoreRange.collapse(true);
      restoreRange.insertNode(fragment);
      return;
    }
  } catch {
    // continue to parent / root last resorts
  }

  try {
    if (insertParent.isConnected) {
      if (nextSibling && nextSibling.parentNode === insertParent) {
        insertParent.insertBefore(fragment, nextSibling);
      } else {
        insertParent.append(fragment);
      }
      return;
    }
  } catch {
    // continue to end-anchor / root
  }

  try {
    if (endAnchor.node.isConnected) {
      const parent = endAnchor.node.nodeType === Node.ELEMENT_NODE
        ? endAnchor.node as Element
        : endAnchor.node.parentElement;
      if (parent?.isConnected) {
        parent.append(fragment);
        return;
      }
    }
  } catch {
    // fall through to root
  }

  // Ultimate fallback: message root — never leave match text detached.
  if (restoreRoot.isConnected) {
    restoreRoot.append(fragment);
  } else {
    // Root disconnected (host tore down the message); still avoid orphaning if a parent exists.
    insertParent.append?.(fragment);
  }
}
