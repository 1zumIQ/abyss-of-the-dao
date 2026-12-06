import { describe, expect, it, beforeEach } from 'vitest';
import { collectWidgetTerms } from './dom-applier';
import { planHighlightDiff } from './dom-diff';
import type { CommittedTermSpan } from './incremental-core';
import type { NormalizedTextSnapshot } from './normalized-text-snapshot';
import {
  advance,
  apply,
  highlight,
  jingJieRecord,
  linXueRecord,
  matcherFor,
  mountMessage,
  snapshotOf,
  widgetId,
} from './__fixtures__/highlight-pipeline';

const shortMatcher = matcherFor(linXueRecord);
const multiMatcher = matcherFor(linXueRecord, jingJieRecord);

function plan(root: Element, snapshot: NormalizedTextSnapshot, spans: readonly CommittedTermSpan[]) {
  return planHighlightDiff({ liveTerms: collectWidgetTerms(root, widgetId), snapshot, spans, widgetId });
}

function plantTerm(termId: string, text: string): Element {
  const term = document.createElement('dao-term');
  term.setAttribute('data-dao-widget-id', widgetId);
  term.setAttribute('data-term-id', termId);
  term.textContent = text;
  return term;
}

describe('planHighlightDiff / differential apply', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('plans insert-only when live DOM has no terms', () => {
    const root = mountMessage('林雪出现');
    const snapshot = snapshotOf(root);

    expect(plan(root, snapshot, advance(snapshot, shortMatcher).spans)).toMatchObject({
      mode: 'differential',
      keep: [],
      remove: [],
      insert: [expect.anything()],
    });
  });

  it('keeps stable live terms and only inserts the new tail span', () => {
    const root = mountMessage('林雪说了境界体系');
    const first = highlight(root, shortMatcher);
    expect(first.applied.status).toBe('applied');
    const keptTerm = root.querySelector('dao-term');
    expect(keptTerm?.textContent).toBe('林雪');

    const snapshot = snapshotOf(root);
    const second = advance(snapshot, multiMatcher, first.advanced);
    expect(second.spans.length).toBeGreaterThanOrEqual(2);

    const diff = plan(root, snapshot, second.spans);
    expect(diff.mode).toBe('differential');
    if (diff.mode !== 'differential') {
      return;
    }
    expect(diff.keep).toHaveLength(1);
    expect(diff.keep[0]?.term).toBe(keptTerm);
    expect(diff.remove).toHaveLength(0);
    expect(diff.insert.some((span) => span.text === '境界体系' || span.text === '境界')).toBe(true);

    const applied = apply(root, snapshot, second.spans);
    expect(applied.status).toBe('applied');
    // Stable 林雪 node must be reused (not unwrapped/recreated).
    expect(root.querySelector('dao-term')).toBe(keptTerm);
    expect(root.querySelectorAll('dao-term').length).toBeGreaterThanOrEqual(2);
    if (applied.status === 'applied') {
      expect(applied.createdTerms).toHaveLength(1);
      expect(applied.createdTerms[0]?.textContent).not.toBe('林雪');
    }
  });

  it('unwrap-only differential clears stale terms without re-wrapping', () => {
    const root = mountMessage('林雪');
    const { snapshot } = highlight(root, shortMatcher);
    expect(root.querySelector('dao-term')).not.toBeNull();

    expect(apply(root, snapshot, [])).toMatchObject({ status: 'applied', createdTerms: [], appliedSpanCount: 0 });
    expect(root.querySelector('dao-term')).toBeNull();
    expect(root.textContent).toBe('林雪');
  });

  it('no-op differential when live terms already match desired spans', () => {
    const root = mountMessage('林雪出现');
    const { advanced } = highlight(root, shortMatcher);
    const term = root.querySelector('dao-term');
    const snapshot = snapshotOf(root);

    const mutations = new MutationObserver(() => undefined);
    mutations.observe(root, { childList: true, characterData: true, subtree: true });
    try {
      expect(apply(root, snapshot, advanced.spans)).toMatchObject({ status: 'applied', createdTerms: [] });
      expect(root.querySelector('dao-term')).toBe(term);
      expect(mutations.takeRecords()).toEqual([]);
    } finally {
      mutations.disconnect();
    }
  });

  it('replaces a live term when only its ordered candidate identities change', () => {
    const root = mountMessage('林雪出现');
    const duplicateMatcher = matcherFor(
      { ...linXueRecord, priority: 0 },
      { ...linXueRecord, id: 'workshop:mod:test:1.0.0:entry_018f1aa0-aaaa-7aaa-8aaa-aaaaaaaaaaaa', priority: 10 },
    );
    const first = highlight(root, duplicateMatcher);
    expect(first.applied.status).toBe('applied');

    const snapshot = snapshotOf(root);
    const second = advance(snapshot, shortMatcher, first.advanced);

    expect(plan(root, snapshot, second.spans)).toMatchObject({ mode: 'full', reason: 'no-reusable-live-terms' });
  });

  it('keeps a remove-only plan differential', () => {
    const root = mountMessage('林雪与境界体系');
    const seed = highlight(root, multiMatcher);
    expect(root.querySelectorAll('dao-term').length).toBeGreaterThanOrEqual(2);

    // Desire only 境界体系 → keep one, remove the other.
    const onlyTail = seed.advanced.spans.filter((span) => span.text === '境界体系' || span.text === '境界');
    expect(onlyTail.length).toBeGreaterThan(0);
    const snapshot = snapshotOf(root);
    const removeOnly = plan(root, snapshot, onlyTail.map((span) => ({
      ...span,
      // Rebind to current snapshot run ids if needed.
      runId: snapshot.matchableRuns[0]?.id ?? span.runId,
    })));

    expect(removeOnly.mode).toBe('differential');
    if (removeOnly.mode !== 'differential') {
      return;
    }
    expect(removeOnly.insert).toHaveLength(0);
    expect(removeOnly.remove.length).toBeGreaterThan(0);
    expect(removeOnly.keep.length).toBeGreaterThan(0);
  });

  it('plans mixed-remove-insert as full when keep would coexist with both ops', () => {
    const root = mountMessage('林雪与境界体系');
    const bare = snapshotOf(root);
    const both = advance(bare, multiMatcher);
    // Apply only 林雪, then plant a stale term in the tail region that matches nothing desired.
    apply(root, bare, both.spans.filter((span) => span.text === '林雪'));
    const firstTerm = root.querySelector('dao-term')!;
    root.insertBefore(plantTerm('stale', '与'), firstTerm.nextSibling);

    const snapshot = snapshotOf(root);
    const mixed = plan(root, snapshot, advance(snapshot, multiMatcher).spans);

    // Stale remove + missing insert + keep → full rebuild, not partial differential.
    expect(mixed).toMatchObject({ mode: 'full', reason: 'mixed-remove-insert' });
  });

  it('remove-only differential unwraps stale terms without recreating keeps', () => {
    const root = mountMessage('林雪与林雪');
    const { advanced } = highlight(root, shortMatcher);
    expect(advanced.spans).toHaveLength(2);
    const terms = collectWidgetTerms(root, widgetId);
    expect(terms).toHaveLength(2);
    const keepTerm = terms[0];

    const snapshot = snapshotOf(root);
    const onlyFirst = [advanced.spans[0]!];
    expect(plan(root, snapshot, onlyFirst)).toMatchObject({
      mode: 'differential',
      keep: [expect.anything()],
      remove: [expect.anything()],
      insert: [],
    });

    expect(apply(root, snapshot, onlyFirst)).toMatchObject({ status: 'applied', createdTerms: [] });
    expect(root.querySelectorAll('dao-term')).toHaveLength(1);
    expect(root.querySelector('dao-term')).toBe(keepTerm);
  });

  it('returns createdTerms only for newly inserted nodes on keep+insert', () => {
    const root = mountMessage('林雪说了境界体系');
    const first = highlight(root, shortMatcher);
    expect(first.applied).toMatchObject({ status: 'applied', createdTerms: [expect.anything()] });
    const kept = root.querySelector('dao-term');

    const second = highlight(root, multiMatcher, first.advanced);
    expect(second.applied.status).toBe('applied');
    if (second.applied.status === 'applied') {
      expect(second.applied.createdTerms.length).toBeGreaterThanOrEqual(1);
      expect(second.applied.createdTerms.every((term) => term !== kept)).toBe(true);
    }
    expect(root.querySelector('dao-term')).toBe(kept);
  });

  it('does not full-rebuild with same snapshot after differential insert failure', () => {
    const root = mountMessage('林雪出现');
    const { advanced } = highlight(root, shortMatcher);
    const kept = root.querySelector('dao-term');

    // An insert with an invalid range makes the plan fail before any insert happens.
    const snapshot = snapshotOf(root);
    const result = apply(root, snapshot, [
      ...advanced.spans,
      { runId: snapshot.matchableRuns[0]?.id ?? 'run-0', start: 0, end: 99, text: 'not-real', recordId: 'x' },
    ]);

    // Pre-insert plan failure preserves keeps (no force-clean).
    expect(result).toMatchObject({ status: 'fallback-needed', termsCleaned: false });
    expect(root.querySelector('dao-term')).toBe(kept);
  });

  it('falls back to full rebuild when live terms are wrong but present', () => {
    const root = mountMessage('');
    // A live term with a mismatched record id.
    root.replaceChildren(plantTerm('wrong-id', '林雪'), document.createTextNode('出现'));
    const snapshot = snapshotOf(root);
    const { spans } = advance(snapshot, shortMatcher);

    expect(plan(root, snapshot, spans)).toMatchObject({ mode: 'full', reason: 'no-reusable-live-terms' });

    expect(apply(root, snapshot, spans).status).toBe('applied');
    expect(root.querySelector('dao-term')?.getAttribute('data-term-id')).toBe('character:林雪');
    expect(root.textContent).toBe('林雪出现');
  });

});
