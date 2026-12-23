import type { CommittedTermSpan } from './incremental-core';
import {
  encodeCandidateIds,
  TERM_CANDIDATE_IDS_ATTRIBUTE,
  TERM_ID_ATTRIBUTE,
  TERM_TAG,
  WIDGET_ID_ATTRIBUTE,
} from './dom-attributes';
import { planHighlightDiff } from './dom-diff';
import {
  planHighlightSpans,
  resolveHighlightSpanRange,
  type HighlightSpanPlan,
} from './span-plan';
import type {
  HighlightSafetyBudget,
  NormalizedTextSnapshot,
} from './normalized-text-snapshot';
import { DEFAULT_HIGHLIGHT_SAFETY_BUDGET } from './normalized-text-snapshot';
import { firstRunSegmentEndingFrom } from './segment-search';

type ApplyFailureResult = {
  status: 'reapply-needed' | 'fallback-needed' | 'skipped';
  reason: string;
  /** The DOM error behind the reason, when one was thrown. */
  cause?: unknown;
  /** True when no widget-owned term nodes remain after this failure. */
  termsCleaned: boolean;
};

export type ApplyResult =
  | {
    status: 'applied';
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
};

type StaticPoint = { node: Node; offset: number };
type TextNodeSpanPlan = HighlightSpanPlan & {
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
  plan: HighlightSpanPlan;
};

type ApplyOperation = TextNodeApplyOperation | RangeApplyOperation;
type ApplyOperationResult =
  | { status: 'applied' }
  | { status: 'reapply-needed'; reason: string }
  | { status: 'fallback-needed'; reason: string; cause?: unknown }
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
  const diff = planHighlightDiff({
    liveTerms: collectWidgetTerms(options.root, options.widgetId),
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
    });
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
}): ApplyResult {
  let operations = 0;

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
  } catch (cause) {
    forceCleanupWidgetTerms(args.root, args.widgetId);
    return { status: 'fallback-needed', reason: 'unwrap-failed', cause, termsCleaned: true };
  }

  if (args.insert.length === 0) return { status: 'applied', createdTerms: [] };

  const planResult = planHighlightSpans(args.snapshot, args.insert);
  if (planResult.status !== 'ok') {
    // No insert mutation yet — preserve kept terms; controller re-extracts.
    return { ...planResult, termsCleaned: false };
  }

  return insertTerms(createApplyOperations(args.snapshot, planResult.plans), { ...args, operationsUsed: operations });
}

/** Runs the constructive inserts under what is left of the budget. A failed insert always ends without widget terms (I3). */
function insertTerms(applyOperations: readonly ApplyOperation[], args: {
  root: Element;
  snapshot: NormalizedTextSnapshot;
  widgetId: string;
  budget: HighlightSafetyBudget;
  operationsUsed: number;
}): ApplyResult {
  let operations = args.operationsUsed;
  const createdTerms: Element[] = [];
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
  }

  return { status: 'applied', createdTerms };
}

function applyFullRebuild(
  options: ApplyCommittedSpansOptions,
  budget: HighlightSafetyBudget,
): ApplyResult {
  const planResult = planHighlightSpans(options.snapshot, options.spans);
  if (planResult.status !== 'ok') {
    return { ...planResult, termsCleaned: false };
  }
  const applyOperations = createApplyOperations(options.snapshot, planResult.plans);
  let operations = 0;

  // Constructive unwrap of existing terms (budgeted).
  try {
    operations = unwrapWidgetTerms(options.root, options.widgetId, budget.maxApplyOperationsPerMessage);
  } catch (cause) {
    forceCleanupWidgetTerms(options.root, options.widgetId);
    return { status: 'fallback-needed', reason: 'unwrap-failed', cause, termsCleaned: true };
  }

  // If budget prevented full unwrap, clean remaining terms and fail closed.
  if (collectWidgetTerms(options.root, options.widgetId).length > 0) {
    forceCleanupWidgetTerms(options.root, options.widgetId);
    return { status: 'fallback-needed', reason: 'apply-budget-exceeded', termsCleaned: true };
  }

  return insertTerms(applyOperations, {
    root: options.root, snapshot: options.snapshot, widgetId: options.widgetId, budget, operationsUsed: operations,
  });
}

function createApplyOperations(
  snapshot: NormalizedTextSnapshot,
  plans: readonly HighlightSpanPlan[],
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
  plan: HighlightSpanPlan,
): TextNodeSpanPlan | undefined {
  const { segmentIndexes } = plan.run;
  // Segments ending before the span cannot hold it, nor can any starting after its start.
  for (
    let position = firstRunSegmentEndingFrom(snapshot.segments, segmentIndexes, plan.absoluteEnd, false);
    position < segmentIndexes.length;
    position += 1
  ) {
    const segment = snapshot.segments[segmentIndexes[position]];
    if (plan.absoluteStart < segment.start) {
      break;
    }
    if (segment.locator?.kind !== 'text-node') {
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
  } catch (cause) {
    return { status: 'fallback-needed', reason: 'text-node-replace-failed', cause };
  }

  createdTerms.push(...newTerms);
  return { status: 'applied' };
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
  const rangeResult = resolveHighlightSpanRange(options.snapshot, plan);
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
    return { status: 'applied' };
  } catch (cause) {
    return { status: 'fallback-needed', reason: 'wrap-exception', cause };
  }
}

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

/** Failure-path cleanup (I3), without a constructive budget. The second pass takes terms that reappeared or were missed. */
function forceCleanupWidgetTerms(root: Element, widgetId: string): void {
  unwrapWidgetTerms(root, widgetId);
  unwrapWidgetTerms(root, widgetId);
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

function createTermElement(
  ownerDocument: Document,
  span: Pick<CommittedTermSpan, 'recordId' | 'candidateIds'>,
  widgetId: string,
): HTMLElement {
  const term = ownerDocument.createElement(TERM_TAG);
  term.setAttribute(TERM_ID_ATTRIBUTE, span.recordId);
  term.setAttribute(WIDGET_ID_ATTRIBUTE, widgetId);
  const candidateIds = encodeCandidateIds(span.candidateIds);
  if (candidateIds !== null) term.setAttribute(TERM_CANDIDATE_IDS_ATTRIBUTE, candidateIds);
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

  // A dao-term with no visible text renders as a blank underlined stub that is
  // still clickable (shadow button underlines whitespace). This can only happen
  // when the resolved range covers text nodes whose live content no longer
  // matches the snapshot (host rewrote the covered text to whitespace/empty
  // after the snapshot was taken). Reject before any destructive extraction:
  // the controller re-snapshots, where whitespace-only nodes drop out of the runs.
  if (!range.toString().trim()) {
    return undefined;
  }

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
      // Neither way can wrap this range; the caller fails with `wrap-failed` and the text stays as it was.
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
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A failed strategy only selects the next one; the root fallback below always restores the text.
  } catch {}

  try {
    if (insertParent.isConnected) {
      if (nextSibling && nextSibling.parentNode === insertParent) {
        insertParent.insertBefore(fragment, nextSibling);
      } else {
        insertParent.append(fragment);
      }
      return;
    }
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A failed strategy only selects the next one; the root fallback below always restores the text.
  } catch {}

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
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A failed strategy only selects the next one; the root fallback below always restores the text.
  } catch {}

  // Ultimate fallback: message root — never leave match text detached.
  if (restoreRoot.isConnected) {
    restoreRoot.append(fragment);
  } else {
    // Root disconnected (host tore down the message); still avoid orphaning if a parent exists.
    insertParent.append?.(fragment);
  }
}
