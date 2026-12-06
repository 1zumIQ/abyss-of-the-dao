import { TERM_TAG, WIDGET_ID_ATTRIBUTE } from './dom-attributes';
import {
  matchesDefaultAutoInstallSkip,
  usesDefaultAutoInstallSkipPolicy,
  type CompiledScanRules,
} from './scan-rules';
import {
  classifyElementBoundary,
  strongerBoundary,
  type SnapshotBoundaryKind,
} from './text-snapshot-policy';

type TextNodeLocator = {
  kind: 'text-node';
  node: Text;
};

export type NormalizedTextSegment = {
  text: string;
  start: number;
  end: number;
  boundaryBefore: SnapshotBoundaryKind;
  boundaryAfter: SnapshotBoundaryKind;
  locator?: TextNodeLocator;
};

export type MatchableTextRun = {
  id: string;
  text: string;
  start: number;
  end: number;
  segmentIndexes: number[];
};

export type NormalizedTextSnapshot = {
  aggregateText: string;
  segments: NormalizedTextSegment[];
  matchableRuns: MatchableTextRun[];
  versionToken: string;
};

export type HighlightSafetyBudget = {
  maxSegmentsPerSnapshot: number;
  maxCharactersPerSnapshot: number;
  maxMatchesPerMessage: number;
  maxApplyOperationsPerMessage: number;
};

type SnapshotExtractionResult =
  | { status: 'ok'; snapshot: NormalizedTextSnapshot }
  | { status: 'skipped'; reason: string }
  | { status: 'budget-exceeded'; reason: string };

export const DEFAULT_HIGHLIGHT_SAFETY_BUDGET: HighlightSafetyBudget = {
  // stream_fade_in can legitimately produce roughly one transparent text node
  // per character. Keep typical 1.8k–2.4k replies inside the supported envelope
  // while retaining a finite guard against hostile/degenerated DOMs.
  maxSegmentsPerSnapshot: 4096,
  maxCharactersPerSnapshot: 100_000,
  maxMatchesPerMessage: 256,
  maxApplyOperationsPerMessage: 768,
};

type ExtractSnapshotOptions = {
  scanRules: CompiledScanRules;
  budget?: Partial<HighlightSafetyBudget>;
  /**
   * When set, dao-term hosts owned by this widget are transparent for re-snapshot.
   * All other dao-* hosts still follow skip rules.
   */
  widgetId?: string;
};

type MutableSegment = {
  text: string;
  boundaryBefore: SnapshotBoundaryKind;
  boundaryAfter: SnapshotBoundaryKind;
  locator?: TextNodeLocator;
};

type SnapshotWalkState = {
  segments: MutableSegment[];
  characterCount: number;
};

type SnapshotWalkContext = {
  root: Element;
  scanRules: CompiledScanRules;
  budget: HighlightSafetyBudget;
  widgetId?: string;
  optimizeStreamTextSegments: boolean;
  /**
   * Whether a closest-ancestor skip rule matches above the root. Only an own
   * term root leaves this open: any other root that is not skipped has no such
   * ancestor.
   */
  skippedAboveRoot: boolean;
};

/**
 * Extract a scanner-visible normalized snapshot from a message root.
 * Applies the same skip semantics as root scanning, with dao-term treated as transparent.
 */
export function extractNormalizedTextSnapshot(
  root: Element,
  options: ExtractSnapshotOptions,
): SnapshotExtractionResult {
  const budget = {
    ...DEFAULT_HIGHLIGHT_SAFETY_BUDGET,
    ...options.budget,
  };

  if (isSkippedElement(root, options.scanRules, options.widgetId)) {
    return { status: 'skipped', reason: 'root-skipped' };
  }

  const walkState: SnapshotWalkState = {
    segments: [],
    characterCount: 0,
  };
  const walkContext: SnapshotWalkContext = {
    root,
    scanRules: options.scanRules,
    budget,
    widgetId: options.widgetId,
    optimizeStreamTextSegments: usesDefaultAutoInstallSkipPolicy(options.scanRules.raw.skip),
    skippedAboveRoot: isOwnWidgetTerm(root, options.widgetId)
      && ancestorMatchesClosestAncestorSkip(root.parentElement, options.scanRules, options.widgetId),
  };
  const walkResult = walkForSegments(
    root,
    walkState,
    'transparent',
    walkContext,
  );
  if (walkResult !== 'ok') {
    return walkResult;
  }

  const segments: NormalizedTextSegment[] = [];
  let offset = 0;
  for (const segment of walkState.segments) {
    const start = offset;
    const end = start + segment.text.length;
    segments.push({
      text: segment.text,
      start,
      end,
      boundaryBefore: segment.boundaryBefore,
      boundaryAfter: segment.boundaryAfter,
      locator: segment.locator,
    });
    offset = end;
  }

  if (offset > budget.maxCharactersPerSnapshot) {
    return { status: 'budget-exceeded', reason: 'max-characters-per-snapshot' };
  }
  if (segments.length > budget.maxSegmentsPerSnapshot) {
    return { status: 'budget-exceeded', reason: 'max-segments-per-snapshot' };
  }

  const aggregateText = segments.map((segment) => segment.text).join('');
  const matchableRuns = buildMatchableRuns(segments);
  const versionToken = buildVersionToken(aggregateText, segments, matchableRuns);

  return {
    status: 'ok',
    snapshot: {
      aggregateText,
      segments,
      matchableRuns,
      versionToken,
    },
  };
}

function walkForSegments(
  node: Node,
  walkState: SnapshotWalkState,
  entryBoundary: SnapshotBoundaryKind,
  context: SnapshotWalkContext,
): 'ok' | SnapshotExtractionResult {
  const { root, budget, widgetId } = context;
  const { segments } = walkState;
  if (segments.length > budget.maxSegmentsPerSnapshot) {
    return { status: 'budget-exceeded', reason: 'max-segments-per-snapshot' };
  }

  if (node.nodeType === Node.TEXT_NODE) {
    const textNode = node as Text;
    return textNode.parentElement
      ? appendTextNodeSegment(textNode, walkState, budget, entryBoundary)
      : 'ok';
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return 'ok';
  }

  const element = node as Element;
  if (element !== root) {
    const streamLeaf = resolveStreamTextSegmentLeaf(
      element,
      context.optimizeStreamTextSegments,
    );
    if (streamLeaf?.status === 'skipped') {
      return 'ok';
    }
    if (streamLeaf?.status === 'text') {
      return appendTextNodeSegment(
        streamLeaf.textNode,
        walkState,
        budget,
        entryBoundary,
      );
    }
  }

  if (element !== root && isSkippedDescendant(element, context)) {
    return 'ok';
  }

  if (element !== root) {
    // Own term hosts are transparent; foreign dao-* hosts are already skipped above.
    if (isOwnWidgetTerm(element, widgetId)) {
      return walkChildren(element, walkState, entryBoundary, context);
    }

    const elementBoundary = classifyElementBoundary(element);
    if (elementBoundary === 'forced-break') {
      // <br> contributes no text but forces a run split via boundary after the previous segment.
      if (segments.length > 0) {
        const last = segments[segments.length - 1];
        last.boundaryAfter = strongerBoundary(last.boundaryAfter, 'forced-break');
      }
      return 'ok';
    }

    if (elementBoundary === undefined) {
      // Transparent host: walk children without introducing a boundary.
      return walkChildren(element, walkState, entryBoundary, context);
    }

    // Semantic host: children form their own boundary-delimited region.
    if (segments.length > 0) {
      const last = segments[segments.length - 1];
      last.boundaryAfter = strongerBoundary(last.boundaryAfter, elementBoundary);
    }

    const childResult = walkChildren(element, walkState, elementBoundary, context);
    if (childResult !== 'ok') {
      return childResult;
    }

    if (segments.length > 0) {
      const last = segments[segments.length - 1];
      last.boundaryAfter = strongerBoundary(last.boundaryAfter, elementBoundary);
    }
    return 'ok';
  }

  return walkChildren(element, walkState, entryBoundary, context);
}

type StreamTextSegmentLeaf =
  | { status: 'text'; textNode: Text }
  | { status: 'skipped' };

/**
 * SillyTavern wraps every Intl.Segmenter result in span.text_segment, including
 * whitespace, below normal Markdown structure such as p/q/em. Recognize those
 * transparent leaves inside the semantic walker so parent boundaries, budgets,
 * skip rules, and arbitrary nesting continue to have one source of truth.
 */
function resolveStreamTextSegmentLeaf(
  element: Element,
  enabled: boolean,
): StreamTextSegmentLeaf | undefined {
  if (!enabled
    || element.tagName !== 'SPAN'
    || !element.classList.contains('text_segment')
    || element.childNodes.length !== 1
    || element.firstChild?.nodeType !== Node.TEXT_NODE) {
    return undefined;
  }
  if (matchesDefaultAutoInstallSkip(element)) {
    return { status: 'skipped' };
  }
  return { status: 'text', textNode: element.firstChild as Text };
}

function appendTextNodeSegment(
  textNode: Text,
  walkState: SnapshotWalkState,
  budget: HighlightSafetyBudget,
  entryBoundary: SnapshotBoundaryKind,
): 'ok' | SnapshotExtractionResult {
  const { segments } = walkState;
  const value = textNode.nodeValue ?? '';
  // Whitespace-only text nodes are not matchable content, but must split runs when they
  // sit between matchable segments (old per-text-node semantics).
  if (!value.trim()) {
    if (segments.length > 0) {
      const last = segments[segments.length - 1];
      last.boundaryAfter = strongerBoundary(last.boundaryAfter, 'forced-break');
    }
    return 'ok';
  }

  if (walkState.characterCount >= budget.maxCharactersPerSnapshot) {
    return { status: 'budget-exceeded', reason: 'max-characters-per-snapshot' };
  }

  const remaining = budget.maxCharactersPerSnapshot - walkState.characterCount;
  const text = value.length > remaining ? value.slice(0, remaining) : value;
  segments.push({
    text,
    boundaryBefore: entryBoundary,
    boundaryAfter: 'transparent',
    locator: { kind: 'text-node', node: textNode },
  });
  walkState.characterCount += text.length;

  return value.length > remaining
    ? { status: 'budget-exceeded', reason: 'max-characters-per-snapshot' }
    : 'ok';
}

function walkChildren(
  element: Element,
  walkState: SnapshotWalkState,
  entryBoundary: SnapshotBoundaryKind,
  context: SnapshotWalkContext,
): 'ok' | SnapshotExtractionResult {
  const { segments } = walkState;
  let nextEntryBoundary = entryBoundary;
  for (let child = element.firstChild; child; child = child.nextSibling) {
    const beforeCount = segments.length;
    const boundaryAfterBefore = segments.length > 0
      ? segments[segments.length - 1].boundaryAfter
      : undefined;
    const result = walkForSegments(child, walkState, nextEntryBoundary, context);
    if (result !== 'ok') {
      return result;
    }
    if (segments.length > beforeCount) {
      // Subsequent siblings continue with transparent adjacency unless a later gap forces a break.
      nextEntryBoundary = 'transparent';
      continue;
    }
    // Whitespace-only text gaps emit no segment but must force a break for the next sibling.
    // Also promote when a nested walk strengthened last.boundaryAfter to forced-break
    // without emitting segments (e.g. whitespace inside a transparent host).
    if (segments.length > 0) {
      const last = segments[segments.length - 1];
      if (
        (child.nodeType === Node.TEXT_NODE && !(child.nodeValue ?? '').trim())
        || (boundaryAfterBefore !== undefined
          && last.boundaryAfter === 'forced-break'
          && boundaryAfterBefore !== 'forced-break')
      ) {
        nextEntryBoundary = strongerBoundary(nextEntryBoundary, 'forced-break');
      }
    }
  }
  return 'ok';
}

function buildMatchableRuns(segments: readonly NormalizedTextSegment[]): MatchableTextRun[] {
  const runs: MatchableTextRun[] = [];
  let currentIndexes: number[] = [];
  let currentTexts: string[] = [];

  const flush = (): void => {
    if (currentIndexes.length === 0) {
      return;
    }
    const first = segments[currentIndexes[0]];
    const last = segments[currentIndexes[currentIndexes.length - 1]];
    runs.push({
      id: `run-${runs.length}`,
      text: currentTexts.join(''),
      start: first.start,
      end: last.end,
      segmentIndexes: currentIndexes,
    });
    currentIndexes = [];
    currentTexts = [];
  };

  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    if (currentIndexes.length === 0) {
      currentIndexes = [index];
      currentTexts = [segment.text];
      continue;
    }

    const previous = segments[index - 1];
    const joinBoundary = strongerBoundary(previous.boundaryAfter, segment.boundaryBefore);
    if (joinBoundary === 'transparent') {
      currentIndexes.push(index);
      currentTexts.push(segment.text);
      continue;
    }

    flush();
    currentIndexes = [index];
    currentTexts = [segment.text];
  }

  flush();
  return runs;
}

function buildVersionToken(
  aggregateText: string,
  segments: readonly NormalizedTextSegment[],
  matchableRuns: readonly MatchableTextRun[],
): string {
  // Token must be stable across transparent host splits (own dao-term, text_segment)
  // so snapshot-first re-extract after apply matches the pre-apply token (Issue 5).
  // Matchable runs already encode forced/semantic boundaries; segment micro-structure
  // is intentionally excluded so bare / with-terms / after-unwrap agree.
  void segments;
  const runShape = matchableRuns
    .map((run) => `${run.start}:${run.end}:${run.text}`)
    .join('|');
  return `${aggregateText.length}:${hashString(`${aggregateText}\n${runShape}`)}`;
}

function hashString(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function isOwnWidgetTerm(element: Element, widgetId?: string): boolean {
  if (element.tagName.toLowerCase() !== TERM_TAG) {
    return false;
  }
  if (!widgetId) {
    return false;
  }
  return element.getAttribute(WIDGET_ID_ATTRIBUTE) === widgetId;
}

function isSkippedElement(
  element: Element,
  scanRules: CompiledScanRules,
  widgetId?: string,
): boolean {
  if (isOwnWidgetTerm(element, widgetId)) {
    return false;
  }
  // Node under test: both mode:self and mode:closest-ancestor (compiled helper
  // starts matching at the element itself for closest-ancestor rules).
  if (elementMatchesAnySkip(element, scanRules)) {
    return true;
  }
  // Ancestor walk: only closest-ancestor rules. mode:self on a wrapper must not
  // hide non-matching descendants. Own dao-term is transparent (not a skip hit).
  return ancestorMatchesClosestAncestorSkip(element.parentElement, scanRules, widgetId);
}

/**
 * `isSkippedElement` for an element the walk reached from the root: every
 * ancestor up to the root was walked without being skipped, so only the
 * element itself and what lies above the root can match.
 */
function isSkippedDescendant(element: Element, context: SnapshotWalkContext): boolean {
  if (isOwnWidgetTerm(element, context.widgetId)) {
    return false;
  }
  const skippedSelf = context.optimizeStreamTextSegments
    ? matchesDefaultAutoInstallSkip(element)
    : elementMatchesAnySkip(element, context.scanRules);
  return skippedSelf || context.skippedAboveRoot;
}

function ancestorMatchesClosestAncestorSkip(
  start: Element | null,
  scanRules: CompiledScanRules,
  widgetId?: string,
): boolean {
  let current: Element | null = start;
  while (current) {
    if (isOwnWidgetTerm(current, widgetId)) {
      current = current.parentElement;
      continue;
    }
    if (elementMatchesClosestAncestorSkip(current, scanRules)) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

/** Match any skip rule mode on this element (self or closest-ancestor). */
function elementMatchesAnySkip(element: Element, scanRules: CompiledScanRules): boolean {
  return scanRules.skip.some((rule) => rule.matches(element));
}

/** Match only mode:closest-ancestor skip rules on this element. */
function elementMatchesClosestAncestorSkip(
  element: Element,
  scanRules: CompiledScanRules,
): boolean {
  return scanRules.skip.some((rule) => rule.mode === 'closest-ancestor' && rule.matches(element));
}
