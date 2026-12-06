import type { TermIndex } from '@daoyuan/content/terms/index';
import { applyCommittedSpans, type ApplyResult } from '../dom-applier';
import { advanceHighlightState, type CommittedTermSpan, type HighlightMessageState } from '../incremental-core';
import { extractNormalizedTextSnapshot, type HighlightSafetyBudget, type NormalizedTextSnapshot } from '../normalized-text-snapshot';
import { compileScanRules, DEFAULT_AUTO_INSTALL_SCAN_RULES } from '../scan-rules';
import { createTermMatcher, type TermMatcher } from '../term-matcher';

export const widgetId = 'w1';

const scanRules = compileScanRules({
  roots: [],
  skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
});

type TermRecord = TermIndex['records'][number];

export const linXueRecord: TermRecord = {
  id: 'character:林雪',
  kind: 'character',
  title: '林雪',
  terms: ['林雪'],
  summary: '广寒宫圣女',
  href: 'https://daoyuan.mayuworld.com/v52/characters/linxue',
  embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/linxue',
  priority: 10,
};

export const jingJieRecord: TermRecord = {
  id: 'lore:境界体系:1',
  kind: 'lore',
  title: '境界',
  terms: ['境界', '境界体系'],
  summary: '境界体系',
  href: 'https://daoyuan.mayuworld.com/v52/lore/jingjie',
  embedHref: 'https://daoyuan.mayuworld.com/embed/v52/lore/jingjie',
  priority: 20,
};

export function matcherFor(...records: TermRecord[]): TermMatcher {
  return createTermMatcher({
    sourceVersion: 'v52',
    generatedAt: '2026-07-06T00:00:00.000Z',
    canonicalOrigin: 'https://daoyuan.mayuworld.com',
    assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
    appOrigin: 'https://daoyuan.mayuworld.com',
    records,
  });
}

/** Mounts host message HTML and returns its `#message` root. */
export function mountMessage(html: string): Element {
  document.body.innerHTML = `<div id="message">${html}</div>`;
  return document.querySelector('#message')!;
}

/** Snapshots the root as the widget would, failing the test unless extraction succeeds. */
export function snapshotOf(root: Element): NormalizedTextSnapshot {
  const extraction = extractNormalizedTextSnapshot(root, { scanRules, widgetId });
  if (extraction.status !== 'ok') {
    throw new Error(`expected an ok snapshot, got ${extraction.status}`);
  }
  return extraction.snapshot;
}

type Advanced = { state: HighlightMessageState; spans: CommittedTermSpan[] };

/** Reconciles matches over a snapshot, continuing from a previous advance when given. */
export function advance(snapshot: NormalizedTextSnapshot, matcher: TermMatcher, previous?: Advanced): Advanced {
  return advanceHighlightState({
    messageId: 1,
    ...(previous === undefined ? {} : { previous: { ...previous.state, committedSpans: previous.spans } }),
    snapshot,
    matcher,
    mode: 'reconcile',
    maxMatches: 10,
  });
}

export function apply(
  root: Element,
  snapshot: NormalizedTextSnapshot,
  spans: readonly CommittedTermSpan[],
  budget?: Partial<HighlightSafetyBudget>,
): ApplyResult {
  return applyCommittedSpans({ root, snapshot, spans, widgetId, ...(budget === undefined ? {} : { budget }) });
}

/** Runs one snapshot → reconcile → apply pass over the root's current DOM. */
export function highlight(root: Element, matcher: TermMatcher, previous?: Advanced) {
  const snapshot = snapshotOf(root);
  const advanced = advance(snapshot, matcher, previous);
  const applied = apply(root, snapshot, advanced.spans);
  return { snapshot, advanced, applied };
}
