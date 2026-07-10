import type { CommittedTermSpan } from './incremental-highlight-core';
import {
  TERM_CANDIDATE_IDS_ATTRIBUTE,
  TERM_ID_ATTRIBUTE,
  TERM_TAG,
  WIDGET_ID_ATTRIBUTE,
} from './highlight-dom-attributes';
import { planHighlightDiff } from './highlight-dom-diff';
import type {
  HighlightSafetyBudget,
  MatchableTextRun,
  NormalizedTextSnapshot,
  NormalizedTextSegment,
} from './normalized-text-snapshot';
import { DEFAULT_HIGHLIGHT_SAFETY_BUDGET } from './normalized-text-snapshot';

export {
  TERM_CANDIDATE_IDS_ATTRIBUTE,
  TERM_ID_ATTRIBUTE,
  TERM_TAG,
  WIDGET_ID_ATTRIBUTE,
} from './highlight-dom-attributes';

type ApplyFailureResult = {
  status: 'reapply-needed' | 'fallback-needed' | 'skipped';
  reason: string;
  /** True when no widget-owned term nodes remain after this failure. */
  termsCleaned: boolean;
};

export type ApplyResult =
  | {
    status: 'applied';
    versionToken: string;
    appliedSpanCount: number;
    /** Newly created dao-term elements from this apply (for stamp/enrichment). */
    createdTerms: Element[];
  }
  | ApplyFailureResult;

export type ApplyCommittedSpansOptions = {
  root: Element;
  snapshot: NormalizedTextSnapshot;
  spans: readonly CommittedTermSpan[];
  widgetId: string;
  budget?: Partial<HighlightSafetyBudget>;
  /**
   * When true (default), reuse live dao-term nodes that still match desired spans
   * and only unwrap/insert the delta. Falls back to full unwrap+reapply when the
   * planner cannot classify live terms safely.
   */
  preferDifferential?: boolean;
};

type StaticPoint = { node: Node; offset: number };
type SpanApplyPlan = {
  span: CommittedTermSpan;
  run: MatchableTextRun;
  absoluteStart: number;
  absoluteEnd: number;
};

type TextNodeSpanPlan = SpanApplyPlan & {
  textNode: Text;
  startOffset: number;
  endOffset: number;
};

type TextNodeApplyOperation = {
  kind: 'text-node';
  absoluteStart: number;
  spans: TextNodeSpanPlan[];
};

type RangeApplyOperation = {
  kind: 'range';
  absoluteStart: number;
  plan: SpanApplyPlan;
};

type ApplyOperation = TextNodeApplyOperation | RangeApplyOperation;
type ApplyOperationResult =
  | { status: 'applied'; appliedSpanCount: number }
  | { status: 'reapply-needed'; reason: string }
  | { status: 'fallback-needed'; reason: string }
  | { status: 'skipped'; reason: string };

/**
 * Idempotent region unwrap/reapply that preserves host HTML structure.
 * Uses DOM Range extraction so transparent wrappers (e.g. stream fade spans) stay intact.
 *
 * Prefers differential apply: keep stable live dao-term nodes, unwrap only stale
 * terms, and wrap only missing spans. Falls back to full unwrap+reapply when the
 * diff planner cannot classify live terms safely (mode: full only).
 *
 * Recovery contract after differential failure:
 * Do NOT rebuild with the same snapshot — insert mutations detach locator text
 * nodes, so a same-snapshot full rebuild often fails again. Return
 * reapply-needed / fallback-needed and let the controller re-extract + retry.
 *
 * Atomicity contract (I3):
 * On any non-applied return after *constructive insert* mutations began:
 *   1) root has zero widgetId-scoped dao-term descendants
 *   2) no host text remains detached from failed extractContents
 * Pre-insert failures (plan resolve) preserve kept terms; removes already applied
 * stay unwrapped. Controller re-snapshot is the durable recovery path.
 * Constructive wraps are budgeted; post-insert failure cleanup unwraps fully.
 */
export function applyCommittedSpans(options: ApplyCommittedSpansOptions): ApplyResult {
  const budget = {
    ...DEFAULT_HIGHLIGHT_SAFETY_BUDGET,
    ...options.budget,
  };
  const preferDifferential = options.preferDifferential !== false;

  if (preferDifferential) {
    const liveTerms = collectWidgetTerms(options.root, options.widgetId);
    const diff = planHighlightDiff({
      liveTerms,
      snapshot: options.snapshot,
      spans: options.spans,
      widgetId: options.widgetId,
    });

    if (diff.mode === 'differential') {
      // Never escalate differential failure into same-snapshot full rebuild.
      return applyDifferentialPlan({
        root: options.root,
        snapshot: options.snapshot,
        widgetId: options.widgetId,
        budget,
        remove: diff.remove,
        insert: diff.insert,
        keptCount: diff.keep.length,
      });
    }
  }

  return applyFullRebuild(options, budget);
}

function applyDifferentialPlan(args: {
  root: Element;
  snapshot: NormalizedTextSnapshot;
  widgetId: string;
  budget: HighlightSafetyBudget;
  remove: readonly Element[];
  insert: readonly CommittedTermSpan[];
  keptCount: number;
}): ApplyResult {
  let operations = 0;
  const createdTerms: Element[] = [];

  // Unwrap only stale terms (budgeted). Kept terms stay in place.
  try {
    for (let index = args.remove.length - 1; index >= 0; index -= 1) {
      if (operations >= args.budget.maxApplyOperationsPerMessage) {
        forceCleanupWidgetTerms(args.root, args.widgetId);
        return { status: 'fallback-needed', reason: 'apply-budget-exceeded', termsCleaned: true };
      }
      unwrapTermElement(args.remove[index]);
      operations += 1;
    }
  } catch {
    forceCleanupWidgetTerms(args.root, args.widgetId);
    return { status: 'fallback-needed', reason: 'unwrap-failed', termsCleaned: true };
  }

  if (args.insert.length === 0) {
    return {
      status: 'applied',
      versionToken: args.snapshot.versionToken,
      appliedSpanCount: args.keptCount,
      createdTerms,
    };
  }

  const planResult = resolveSpanApplyPlans(args.snapshot, args.insert);
  if (planResult.status !== 'ok') {
    // No insert mutation yet — preserve kept terms; controller re-extracts.
    return { ...planResult, termsCleaned: false };
  }

  const applyOperations = createApplyOperations(args.snapshot, planResult.plans);
  let inserted = 0;

  for (const operation of applyOperations) {
    const operationCost = applyOperationCost(operation);
    if (operations + operationCost > args.budget.maxApplyOperationsPerMessage) {
      forceCleanupWidgetTerms(args.root, args.widgetId);
      return { status: 'fallback-needed', reason: 'apply-budget-exceeded', termsCleaned: true };
    }

    const operationResult = applyOperation(operation, {
      root: args.root,
      snapshot: args.snapshot,
      widgetId: args.widgetId,
      createdTerms,
    });
    if (operationResult.status !== 'applied') {
      // Insert path may have partially mutated DOM even when status is non-applied
      // (e.g. extractContents + restore). Always clean widget terms after an insert attempt.
      forceCleanupWidgetTerms(args.root, args.widgetId);
      return { ...operationResult, termsCleaned: true };
    }
    operations += operationCost;
    inserted += operationResult.appliedSpanCount;
  }

  return {
    status: 'applied',
    versionToken: args.snapshot.versionToken,
    appliedSpanCount: args.keptCount + inserted,
    createdTerms,
  };
}

function applyFullRebuild(
  options: ApplyCommittedSpansOptions,
  budget: HighlightSafetyBudget,
): ApplyResult {
  const planResult = resolveSpanApplyPlans(options.snapshot, options.spans);
  if (planResult.status !== 'ok') {
    return { ...planResult, termsCleaned: false };
  }
  const applyOperations = createApplyOperations(options.snapshot, planResult.plans);
  let operations = 0;
  const createdTerms: Element[] = [];

  // Constructive unwrap of existing terms (budgeted).
  try {
    operations += unwrapWidgetTerms(
      options.root,
      options.widgetId,
      budget.maxApplyOperationsPerMessage - operations,
    );
  } catch {
    forceCleanupWidgetTerms(options.root, options.widgetId);
    return { status: 'fallback-needed', reason: 'unwrap-failed', termsCleaned: true };
  }

  // If budget prevented full unwrap, clean remaining terms and fail closed.
  if (collectWidgetTerms(options.root, options.widgetId).length > 0) {
    forceCleanupWidgetTerms(options.root, options.widgetId);
    return { status: 'fallback-needed', reason: 'apply-budget-exceeded', termsCleaned: true };
  }

  // Empty desired set: unwrap-only success.
  if (options.spans.length === 0) {
    return {
      status: 'applied',
      versionToken: options.snapshot.versionToken,
      appliedSpanCount: 0,
      createdTerms,
    };
  }

  let applied = 0;
  for (const operation of applyOperations) {
    const operationCost = applyOperationCost(operation);
    if (operations + operationCost > budget.maxApplyOperationsPerMessage) {
      forceCleanupWidgetTerms(options.root, options.widgetId);
      return { status: 'fallback-needed', reason: 'apply-budget-exceeded', termsCleaned: true };
    }

    const operationResult = applyOperation(operation, {
      root: options.root,
      snapshot: options.snapshot,
      widgetId: options.widgetId,
      createdTerms,
    });
    if (operationResult.status !== 'applied') {
      forceCleanupWidgetTerms(options.root, options.widgetId);
      return { ...operationResult, termsCleaned: true };
    }
    operations += operationCost;
    applied += operationResult.appliedSpanCount;
  }

  return {
    status: 'applied',
    versionToken: options.snapshot.versionToken,
    appliedSpanCount: applied,
    createdTerms,
  };
}

function resolveSpanApplyPlans(
  snapshot: NormalizedTextSnapshot,
  spans: readonly CommittedTermSpan[],
): { status: 'ok'; plans: SpanApplyPlan[] } | { status: 'fallback-needed'; reason: string } {
  const runsById = new Map(snapshot.matchableRuns.map((run) => [run.id, run]));
  const plans: SpanApplyPlan[] = [];

  for (const span of spans) {
    const run = runsById.get(span.runId);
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

    plans.push({
      span,
      run,
      absoluteStart: run.start + span.start,
      absoluteEnd: run.start + span.end,
    });
  }

  return { status: 'ok', plans };
}

function createApplyOperations(
  snapshot: NormalizedTextSnapshot,
  plans: readonly SpanApplyPlan[],
): ApplyOperation[] {
  const textNodeOperations = new Map<Text, TextNodeApplyOperation>();
  const operations: ApplyOperation[] = [];

  for (const plan of plans) {
    const textNodePlan = resolveSingleTextNodePlan(snapshot, plan);
    if (!textNodePlan) {
      operations.push({
        kind: 'range',
        absoluteStart: plan.absoluteStart,
        plan,
      });
      continue;
    }

    const existing = textNodeOperations.get(textNodePlan.textNode);
    if (existing) {
      existing.spans.push(textNodePlan);
      existing.absoluteStart = Math.min(existing.absoluteStart, textNodePlan.absoluteStart);
    } else {
      const operation: TextNodeApplyOperation = {
        kind: 'text-node',
        absoluteStart: textNodePlan.absoluteStart,
        spans: [textNodePlan],
      };
      textNodeOperations.set(textNodePlan.textNode, operation);
      operations.push(operation);
    }
  }

  for (const operation of textNodeOperations.values()) {
    operation.spans.sort((left, right) => left.startOffset - right.startOffset || left.endOffset - right.endOffset);
  }

  return operations.sort((left, right) => right.absoluteStart - left.absoluteStart);
}

function resolveSingleTextNodePlan(
  snapshot: NormalizedTextSnapshot,
  plan: SpanApplyPlan,
): TextNodeSpanPlan | undefined {
  for (const segmentIndex of plan.run.segmentIndexes) {
    const segment = snapshot.segments[segmentIndex];
    if (
      plan.absoluteStart < segment.start
      || plan.absoluteEnd > segment.end
      || segment.locator?.kind !== 'text-node'
    ) {
      continue;
    }

    return {
      ...plan,
      textNode: segment.locator.node,
      startOffset: plan.absoluteStart - segment.start,
      endOffset: plan.absoluteEnd - segment.start,
    };
  }

  return undefined;
}

function applyOperationCost(operation: ApplyOperation): number {
  return operation.kind === 'text-node' ? operation.spans.length : 1;
}

function applyOperation(
  operation: ApplyOperation,
  options: {
    root: Element;
    snapshot: NormalizedTextSnapshot;
    widgetId: string;
    createdTerms: Element[];
  },
): ApplyOperationResult {
  return operation.kind === 'text-node'
    ? applyTextNodeOperation(operation, options.widgetId, options.createdTerms)
    : applyRangeOperation(operation, options);
}

function applyTextNodeOperation(
  operation: TextNodeApplyOperation,
  widgetId: string,
  createdTerms: Element[],
): ApplyOperationResult {
  const textNode = operation.spans[0]?.textNode;
  const parent = textNode?.parentNode;
  if (!textNode || !parent || !textNode.isConnected) {
    return { status: 'reapply-needed', reason: 'stale-locator' };
  }

  const text = textNode.nodeValue ?? '';
  const ownerDocument = textNode.ownerDocument;
  const fragment = ownerDocument.createDocumentFragment();
  let cursor = 0;
  const newTerms: Element[] = [];

  for (const plan of operation.spans) {
    if (plan.startOffset < cursor || plan.endOffset > text.length) {
      return { status: 'fallback-needed', reason: 'overlapping-text-node-spans' };
    }
    if (text.slice(plan.startOffset, plan.endOffset) !== plan.span.text) {
      return { status: 'reapply-needed', reason: 'span-text-mismatch' };
    }
    if (plan.startOffset > cursor) {
      fragment.append(ownerDocument.createTextNode(text.slice(cursor, plan.startOffset)));
    }

    const term = createTermElement(ownerDocument, plan.span, widgetId);
    term.textContent = text.slice(plan.startOffset, plan.endOffset);
    fragment.append(term);
    newTerms.push(term);
    cursor = plan.endOffset;
  }

  if (cursor < text.length) {
    fragment.append(ownerDocument.createTextNode(text.slice(cursor)));
  }

  try {
    parent.replaceChild(fragment, textNode);
  } catch {
    return { status: 'fallback-needed', reason: 'text-node-replace-failed' };
  }

  createdTerms.push(...newTerms);
  return { status: 'applied', appliedSpanCount: operation.spans.length };
}

function applyRangeOperation(
  operation: RangeApplyOperation,
  options: {
    root: Element;
    snapshot: NormalizedTextSnapshot;
    widgetId: string;
    createdTerms: Element[];
  },
): ApplyOperationResult {
  const { plan } = operation;
  const rangeResult = resolveSpanRange(options.snapshot, plan.run, plan.span.start, plan.span.end);
  if (rangeResult.status !== 'ok') {
    return {
      status: rangeResult.status === 'semantic-cross' ? 'fallback-needed' : 'reapply-needed',
      reason: rangeResult.reason,
    };
  }

  try {
    const term = wrapRangeWithTerm(rangeResult.range, {
      recordId: plan.span.recordId,
      candidateIds: plan.span.candidateIds,
      widgetId: options.widgetId,
      restoreRoot: options.root,
    });
    if (!term) {
      return { status: 'fallback-needed', reason: 'wrap-failed' };
    }
    options.createdTerms.push(term);
    return { status: 'applied', appliedSpanCount: 1 };
  } catch {
    return { status: 'fallback-needed', reason: 'wrap-exception' };
  }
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

function createTermElement(
  ownerDocument: Document,
  span: Pick<CommittedTermSpan, 'recordId' | 'candidateIds'>,
  widgetId: string,
): HTMLElement {
  const term = ownerDocument.createElement(TERM_TAG);
  term.setAttribute(TERM_ID_ATTRIBUTE, span.recordId);
  term.setAttribute(WIDGET_ID_ATTRIBUTE, widgetId);
  if (span.candidateIds && span.candidateIds.length > 1) {
    term.setAttribute(TERM_CANDIDATE_IDS_ATTRIBUTE, span.candidateIds.join('\n'));
  }
  return term;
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

  const term = createTermElement(ownerDocument, meta, meta.widgetId);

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
