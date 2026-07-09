import { applyCommittedSpans } from './highlight-dom-applier';
import { advanceHighlightState } from './incremental-highlight-core';
import {
  DEFAULT_HIGHLIGHT_SAFETY_BUDGET,
  extractNormalizedTextSnapshot,
  type HighlightSafetyBudget,
} from './normalized-text-snapshot';
import type { CompiledScanRules } from './scan-rules';
import type { TermMatcher } from './term-matcher';

export type ScanResult = {
  replacementCount: number;
};

export type ScanOptions = {
  scanRules: CompiledScanRules;
  maxMatchesPerRoot?: number;
  maxTextNodesPerRoot?: number;
  maxTextCharactersPerRoot?: number;
  widgetId?: string;
};

/**
 * Compatibility one-shot scanner used by unit tests and migration shims.
 * New runtime path should prefer streaming-highlight-controller.
 *
 * Still supports data-daoyuan-term-processed as a shim-only skip marker.
 */
const PROCESSED_ATTRIBUTE = 'data-daoyuan-term-processed';
const SHIM_WIDGET_ID = 'dao-scan-shim';

export function scanElementForTerms(
  root: Element,
  matcher: TermMatcher,
  options: ScanOptions,
): ScanResult {
  if (root.getAttribute(PROCESSED_ATTRIBUTE) === 'true') {
    return { replacementCount: 0 };
  }

  const maxMatchesPerRoot = normalizeNonNegativeLimit(
    options.maxMatchesPerRoot,
    DEFAULT_HIGHLIGHT_SAFETY_BUDGET.maxMatchesPerMessage,
  );
  const maxTextNodesPerRoot = normalizeNonNegativeLimit(
    options.maxTextNodesPerRoot,
    DEFAULT_HIGHLIGHT_SAFETY_BUDGET.maxSegmentsPerSnapshot,
  );
  const maxTextCharactersPerRoot = normalizeNonNegativeLimit(
    options.maxTextCharactersPerRoot,
    DEFAULT_HIGHLIGHT_SAFETY_BUDGET.maxCharactersPerSnapshot,
  );

  if (
    maxMatchesPerRoot <= 0
    || maxTextNodesPerRoot <= 0
    || maxTextCharactersPerRoot <= 0
  ) {
    return { replacementCount: 0 };
  }

  const budget: Partial<HighlightSafetyBudget> = {
    maxSegmentsPerSnapshot: maxTextNodesPerRoot,
    maxCharactersPerSnapshot: maxTextCharactersPerRoot,
    maxMatchesPerMessage: maxMatchesPerRoot,
    maxApplyOperationsPerMessage: DEFAULT_HIGHLIGHT_SAFETY_BUDGET.maxApplyOperationsPerMessage,
  };

  const widgetId = options.widgetId ?? SHIM_WIDGET_ID;
  const extraction = extractNormalizedTextSnapshot(root, {
    scanRules: options.scanRules,
    budget,
    widgetId,
  });

  if (extraction.status !== 'ok') {
    return { replacementCount: 0 };
  }

  // One-shot shim always fully commits (non-streaming reconcile).
  const advanced = advanceHighlightState({
    messageId: 0,
    snapshot: extraction.snapshot,
    matcher,
    mode: 'reconcile',
    maxMatches: maxMatchesPerRoot,
  });

  if (advanced.spans.length === 0) {
    return { replacementCount: 0 };
  }

  const applyResult = applyCommittedSpans({
    root,
    snapshot: extraction.snapshot,
    spans: advanced.spans,
    widgetId,
    budget,
  });

  if (applyResult.status !== 'applied' || applyResult.appliedSpanCount <= 0) {
    return { replacementCount: 0 };
  }

  root.setAttribute(PROCESSED_ATTRIBUTE, 'true');
  return { replacementCount: applyResult.appliedSpanCount };
}

function normalizeNonNegativeLimit(value: number | undefined, fallback: number): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isFinite(value)) {
    return value > 0 ? Number.POSITIVE_INFINITY : 0;
  }
  return Math.max(0, Math.trunc(value));
}
