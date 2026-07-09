import {
  collectWidgetTerms,
} from './highlight-dom-applier';
import {
  orderSpansByAbsoluteOffset,
  termMatchesSpan,
} from './highlight-dom-diff';
import type { CommittedTermSpan } from './incremental-highlight-core';
import type { NormalizedTextSnapshot } from './normalized-text-snapshot';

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

  const orderedSpans = orderSpansByAbsoluteOffset(options.snapshot, options.spans);
  for (let index = 0; index < orderedSpans.length; index += 1) {
    const term = terms[index];
    const span = orderedSpans[index];
    if (!termMatchesSpan(options.snapshot, options.widgetId, term, span)) {
      return false;
    }
  }

  return true;
}
