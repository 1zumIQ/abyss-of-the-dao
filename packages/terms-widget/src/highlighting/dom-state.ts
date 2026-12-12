import { TERM_TAG, WIDGET_ID_ATTRIBUTE } from './dom-attributes';
import {
  collectWidgetTerms,
} from './dom-applier';
import {
  orderSpansByAbsoluteOffset,
  termMatchesSpan,
} from './dom-diff';
import type { CommittedTermSpan } from './incremental-core';
import type { NormalizedTextSnapshot } from './normalized-text-snapshot';

type HighlightDomStateOptions = {
  root: Element;
  snapshot: NormalizedTextSnapshot;
  spans: readonly CommittedTermSpan[];
  widgetId: string;
};

/** Installation assigns each instance a selector-safe dao-widget-<number> ID. */
export function hasWidgetTerms(root: Element, widgetId: string): boolean {
  const selector = `${TERM_TAG}[${WIDGET_ID_ATTRIBUTE}="${widgetId}"]`;
  return root.matches(selector) || root.querySelector(selector) !== null;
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
