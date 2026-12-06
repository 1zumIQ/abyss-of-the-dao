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

/** Whether `collectWidgetTerms(root, widgetId)` finds any term, stopping at the first. */
export function hasWidgetTerms(root: Element, widgetId: string): boolean {
  if (root.tagName.toLowerCase() === TERM_TAG && (!widgetId || root.getAttribute(WIDGET_ID_ATTRIBUTE) === widgetId)) {
    return true;
  }
  if (!widgetId) {
    return root.querySelector(TERM_TAG) !== null;
  }
  if (!SELECTOR_UNSAFE_CHARACTERS.test(widgetId)) {
    return root.querySelector(`${TERM_TAG}[${WIDGET_ID_ATTRIBUTE}="${cssStringContent(widgetId)}"]`) !== null;
  }
  const terms = root.querySelectorAll(TERM_TAG);
  for (let index = 0; index < terms.length; index += 1) {
    if (terms.item(index)?.getAttribute(WIDGET_ID_ATTRIBUTE) === widgetId) {
      return true;
    }
  }
  return false;
}

/** Characters a CSS string cannot carry verbatim: NUL and lone surrogates. */
const SELECTOR_UNSAFE_CHARACTERS = /[\0\uD800-\uDFFF]/;

/** The contents of a double-quoted CSS string holding `value`, as CSSOM serializes a string. */
function cssStringContent(value: string): string {
  return value.replace(/["\\\u0001-\u001F\u007F]/g, (character) => (
    character === '"' || character === '\\'
      ? `\\${character}`
      : `\\${character.charCodeAt(0).toString(16)} `
  ));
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
