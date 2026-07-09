import type { CompiledScanRules } from './scan-rules';
import {
  classifyElementBoundary,
  strongerBoundary,
  type SnapshotBoundaryKind,
} from './text-snapshot-policy';

export type { SnapshotBoundaryKind };

export type TextNodeLocator = {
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

export type SnapshotExtractionResult =
  | { status: 'ok'; snapshot: NormalizedTextSnapshot }
  | { status: 'skipped'; reason: string }
  | { status: 'budget-exceeded'; reason: string };

export const DEFAULT_HIGHLIGHT_SAFETY_BUDGET: HighlightSafetyBudget = {
  maxSegmentsPerSnapshot: 500,
  maxCharactersPerSnapshot: 100_000,
  maxMatchesPerMessage: 100,
  maxApplyOperationsPerMessage: 400,
};

export type ExtractSnapshotOptions = {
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
  const walkResult = walkForSegments(
    root,
    root,
    options.scanRules,
    walkState,
    budget,
    'transparent',
    options.widgetId,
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
  root: Element,
  node: Node,
  scanRules: CompiledScanRules,
  walkState: SnapshotWalkState,
  budget: HighlightSafetyBudget,
  entryBoundary: SnapshotBoundaryKind,
  widgetId?: string,
): 'ok' | SnapshotExtractionResult {
  const { segments } = walkState;
  if (segments.length > budget.maxSegmentsPerSnapshot) {
    return { status: 'budget-exceeded', reason: 'max-segments-per-snapshot' };
  }

  if (node.nodeType === Node.TEXT_NODE) {
    const textNode = node as Text;
    const parent = textNode.parentElement;
    if (!parent || isSkippedTextContainer(parent, root, scanRules, widgetId)) {
      return 'ok';
    }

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

    if (value.length > remaining) {
      return { status: 'budget-exceeded', reason: 'max-characters-per-snapshot' };
    }
    return 'ok';
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return 'ok';
  }

  const element = node as Element;
  if (element !== root && isSkippedElement(element, scanRules, widgetId)) {
    return 'ok';
  }

  if (element !== root) {
    // Own term hosts are transparent; foreign dao-* hosts are already skipped above.
    if (isOwnWidgetTerm(element, widgetId)) {
      return walkChildren(root, element, scanRules, walkState, budget, entryBoundary, widgetId);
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
      return walkChildren(root, element, scanRules, walkState, budget, entryBoundary, widgetId);
    }

    // Semantic host: children form their own boundary-delimited region.
    if (segments.length > 0) {
      const last = segments[segments.length - 1];
      last.boundaryAfter = strongerBoundary(last.boundaryAfter, elementBoundary);
    }

    const childResult = walkChildren(root, element, scanRules, walkState, budget, elementBoundary, widgetId);
    if (childResult !== 'ok') {
      return childResult;
    }

    if (segments.length > 0) {
      const last = segments[segments.length - 1];
      last.boundaryAfter = strongerBoundary(last.boundaryAfter, elementBoundary);
    }
    return 'ok';
  }

  return walkChildren(root, element, scanRules, walkState, budget, entryBoundary, widgetId);
}

function walkChildren(
  root: Element,
  element: Element,
  scanRules: CompiledScanRules,
  walkState: SnapshotWalkState,
  budget: HighlightSafetyBudget,
  entryBoundary: SnapshotBoundaryKind,
  widgetId?: string,
): 'ok' | SnapshotExtractionResult {
  const { segments } = walkState;
  let nextEntryBoundary = entryBoundary;
  for (const child of Array.from(element.childNodes)) {
    const beforeCount = segments.length;
    const boundaryAfterBefore = segments.length > 0
      ? segments[segments.length - 1].boundaryAfter
      : undefined;
    const result = walkForSegments(root, child, scanRules, walkState, budget, nextEntryBoundary, widgetId);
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
  let currentText = '';
  let currentStart = 0;

  const flush = (): void => {
    if (currentIndexes.length === 0) {
      return;
    }
    const first = segments[currentIndexes[0]];
    const last = segments[currentIndexes[currentIndexes.length - 1]];
    runs.push({
      id: `run-${runs.length}`,
      text: currentText,
      start: first.start,
      end: last.end,
      segmentIndexes: currentIndexes,
    });
    currentIndexes = [];
    currentText = '';
  };

  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    if (currentIndexes.length === 0) {
      currentIndexes = [index];
      currentText = segment.text;
      currentStart = segment.start;
      continue;
    }

    const previous = segments[index - 1];
    const joinBoundary = strongerBoundary(previous.boundaryAfter, segment.boundaryBefore);
    if (joinBoundary === 'transparent') {
      currentIndexes.push(index);
      currentText += segment.text;
      continue;
    }

    flush();
    currentIndexes = [index];
    currentText = segment.text;
    currentStart = segment.start;
  }

  flush();
  void currentStart;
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
  if (element.tagName.toLowerCase() !== 'dao-term') {
    return false;
  }
  if (!widgetId) {
    return false;
  }
  return element.getAttribute('data-dao-widget-id') === widgetId;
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

function isSkippedTextContainer(
  element: Element,
  root: Element,
  scanRules: CompiledScanRules,
  widgetId?: string,
): boolean {
  // Walk up from the text's parent; own dao-term hosts are transparent.
  // Start node matches any mode; further ancestors match closest-ancestor only.
  let current: Element | null = element;
  let isStart = true;
  while (current) {
    if (isOwnWidgetTerm(current, widgetId)) {
      if (current === root) {
        return false;
      }
      current = current.parentElement;
      isStart = false;
      continue;
    }
    if (isStart) {
      if (elementMatchesAnySkip(current, scanRules)) {
        return true;
      }
    } else if (elementMatchesClosestAncestorSkip(current, scanRules)) {
      return true;
    }
    if (current === root) {
      return false;
    }
    current = current.parentElement;
    isStart = false;
  }
  return false;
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
