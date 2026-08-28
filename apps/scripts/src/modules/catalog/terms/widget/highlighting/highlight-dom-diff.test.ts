import { describe, expect, it, beforeEach } from 'vitest';
import {
  applyCommittedSpans,
  collectWidgetTerms,
  unwrapWidgetTerms,
} from './highlight-dom-applier';
import { planHighlightDiff } from './highlight-dom-diff';
import { extractNormalizedTextSnapshot } from './normalized-text-snapshot';
import { compileScanRules, DEFAULT_AUTO_INSTALL_SCAN_RULES } from './scan-rules';
import { advanceHighlightState } from './incremental-highlight-core';
import { createTermMatcher } from './term-matcher';
import type { TermIndex } from '@daoyuan/catalog/terms/index';

const scanRules = compileScanRules({
  roots: [],
  skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
});

const termIndex: TermIndex = {
  sourceVersion: 'v52',
  generatedAt: '2026-07-06T00:00:00.000Z',
  canonicalOrigin: 'https://daoyuan.mayuworld.com',
  assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
  appOrigin: 'https://daoyuan.mayuworld.com',
  records: [
    {
      id: 'character:林雪',
      kind: 'character',
      title: '林雪',
      terms: ['林雪'],
      summary: '广寒宫圣女',
      href: 'https://daoyuan.mayuworld.com/v52/characters/linxue',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/linxue',
      priority: 10,
    },
    {
      id: 'lore:境界体系:1',
      kind: 'lore',
      title: '境界',
      terms: ['境界', '境界体系'],
      summary: '境界体系',
      href: 'https://daoyuan.mayuworld.com/v52/lore/jingjie',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/lore/jingjie',
      priority: 20,
    },
  ],
};

const shortMatcher = createTermMatcher({
  ...termIndex,
  records: [termIndex.records[0]],
});

const multiMatcher = createTermMatcher(termIndex);

describe('planHighlightDiff / differential apply', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('plans insert-only when live DOM has no terms', () => {
    document.body.innerHTML = '<div id="message">林雪出现</div>';
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }
    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher: shortMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });

    const plan = planHighlightDiff({
      liveTerms: collectWidgetTerms(root, 'w1'),
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: 'w1',
    });

    expect(plan.mode).toBe('differential');
    if (plan.mode !== 'differential') {
      return;
    }
    expect(plan.keep).toHaveLength(0);
    expect(plan.remove).toHaveLength(0);
    expect(plan.insert).toHaveLength(1);
  });

  it('keeps stable live terms and only inserts the new tail span', () => {
    document.body.innerHTML = '<div id="message">林雪说了境界体系</div>';
    const root = document.querySelector('#message')!;
    const firstSnap = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(firstSnap.status).toBe('ok');
    if (firstSnap.status !== 'ok') {
      return;
    }

    // Apply only the first term.
    const firstAdvance = advanceHighlightState({
      messageId: 1,
      snapshot: firstSnap.snapshot,
      matcher: shortMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    const firstApply = applyCommittedSpans({
      root,
      snapshot: firstSnap.snapshot,
      spans: firstAdvance.spans,
      widgetId: 'w1',
    });
    expect(firstApply.status).toBe('applied');
    const keptTerm = root.querySelector('dao-term');
    expect(keptTerm?.textContent).toBe('林雪');

    // Re-snapshot with multi-matcher desired set (林雪 + 境界体系).
    const secondSnap = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(secondSnap.status).toBe('ok');
    if (secondSnap.status !== 'ok') {
      return;
    }
    const secondAdvance = advanceHighlightState({
      messageId: 1,
      previous: {
        ...firstAdvance.state,
        lastAppliedVersionToken: firstSnap.snapshot.versionToken,
        committedSpans: firstAdvance.spans,
      },
      snapshot: secondSnap.snapshot,
      matcher: multiMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    expect(secondAdvance.spans.length).toBeGreaterThanOrEqual(2);

    const plan = planHighlightDiff({
      liveTerms: collectWidgetTerms(root, 'w1'),
      snapshot: secondSnap.snapshot,
      spans: secondAdvance.spans,
      widgetId: 'w1',
    });

    expect(plan.mode).toBe('differential');
    if (plan.mode !== 'differential') {
      return;
    }
    expect(plan.keep).toHaveLength(1);
    expect(plan.keep[0]?.term).toBe(keptTerm);
    expect(plan.remove).toHaveLength(0);
    expect(plan.insert.some((span) => span.text === '境界体系' || span.text === '境界')).toBe(true);

    const replaceChild = Node.prototype.replaceChild;
    let replaceCalls = 0;
    Node.prototype.replaceChild = function patchedReplaceChild<T extends Node>(
      this: Node,
      newChild: Node,
      oldChild: T,
    ): T {
      replaceCalls += 1;
      return replaceChild.call(this, newChild, oldChild) as T;
    };

    try {
      const applied = applyCommittedSpans({
        root,
        snapshot: secondSnap.snapshot,
        spans: secondAdvance.spans,
        widgetId: 'w1',
      });
      expect(applied.status).toBe('applied');
      // Stable 林雪 node must be reused (not unwrapped/recreated).
      expect(root.querySelector('dao-term')).toBe(keptTerm);
      expect(root.querySelectorAll('dao-term').length).toBeGreaterThanOrEqual(2);
      // Only the new span should cause a text-node replace (not a full rebuild).
      expect(replaceCalls).toBe(1);
      if (applied.status === 'applied') {
        expect(applied.createdTerms).toHaveLength(1);
        expect(applied.createdTerms[0]?.textContent).not.toBe('林雪');
      }
    } finally {
      Node.prototype.replaceChild = replaceChild;
    }
  });

  it('unwrap-only differential clears stale terms without re-wrapping', () => {
    document.body.innerHTML = '<div id="message">林雪</div>';
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }
    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher: shortMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    applyCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: 'w1',
    });
    expect(root.querySelector('dao-term')).not.toBeNull();

    const cleared = applyCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: [],
      widgetId: 'w1',
    });
    expect(cleared.status).toBe('applied');
    if (cleared.status === 'applied') {
      expect(cleared.createdTerms).toHaveLength(0);
      expect(cleared.appliedSpanCount).toBe(0);
    }
    expect(root.querySelector('dao-term')).toBeNull();
    expect(root.textContent).toBe('林雪');
  });

  it('no-op differential when live terms already match desired spans', () => {
    document.body.innerHTML = '<div id="message">林雪出现</div>';
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }
    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher: shortMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    applyCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: 'w1',
    });
    const term = root.querySelector('dao-term');

    const againSnap = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(againSnap.status).toBe('ok');
    if (againSnap.status !== 'ok') {
      return;
    }

    const replaceChild = Node.prototype.replaceChild;
    let replaceCalls = 0;
    Node.prototype.replaceChild = function patchedReplaceChild<T extends Node>(
      this: Node,
      newChild: Node,
      oldChild: T,
    ): T {
      replaceCalls += 1;
      return replaceChild.call(this, newChild, oldChild) as T;
    };

    try {
      const again = applyCommittedSpans({
        root,
        snapshot: againSnap.snapshot,
        spans: advanced.spans,
        widgetId: 'w1',
      });
      expect(again.status).toBe('applied');
      expect(root.querySelector('dao-term')).toBe(term);
      expect(replaceCalls).toBe(0);
      if (again.status === 'applied') {
        expect(again.createdTerms).toHaveLength(0);
      }
    } finally {
      Node.prototype.replaceChild = replaceChild;
    }
  });

  it('replaces a live term when only its ordered candidate identities change', () => {
    document.body.innerHTML = '<div id="message">林雪出现</div>';
    const root = document.querySelector('#message')!;
    const duplicateMatcher = createTermMatcher({
      ...termIndex,
      records: [
        { ...termIndex.records[0], priority: 0 },
        {
          ...termIndex.records[0],
          id: 'workshop:mod:test:1.0.0:entry_018f1aa0-aaaa-7aaa-8aaa-aaaaaaaaaaaa',
          priority: 10,
        },
      ],
    });
    const firstSnap = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(firstSnap.status).toBe('ok');
    if (firstSnap.status !== 'ok') {
      return;
    }
    const firstAdvance = advanceHighlightState({
      messageId: 1,
      snapshot: firstSnap.snapshot,
      matcher: duplicateMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    expect(applyCommittedSpans({
      root,
      snapshot: firstSnap.snapshot,
      spans: firstAdvance.spans,
      widgetId: 'w1',
    }).status).toBe('applied');

    const secondSnap = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(secondSnap.status).toBe('ok');
    if (secondSnap.status !== 'ok') {
      return;
    }
    const secondAdvance = advanceHighlightState({
      messageId: 1,
      previous: {
        ...firstAdvance.state,
        committedSpans: firstAdvance.spans,
        lastAppliedVersionToken: firstSnap.snapshot.versionToken,
      },
      snapshot: secondSnap.snapshot,
      matcher: shortMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    const plan = planHighlightDiff({
      liveTerms: collectWidgetTerms(root, 'w1'),
      snapshot: secondSnap.snapshot,
      spans: secondAdvance.spans,
      widgetId: 'w1',
    });

    expect(plan.mode).toBe('full');
    if (plan.mode !== 'full') {
      return;
    }
    expect(plan.reason).toBe('no-reusable-live-terms');
  });

  it('plans mixed-remove-insert as full when keep would coexist with both ops', () => {
    document.body.innerHTML = '<div id="message">林雪与境界体系</div>';
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }

    // Seed only 林雪 live, then desire a different single span (境界体系) so keep=0
    // is full; for keep>0 mixed, plant two terms then desire one overlapping replace.
    const seed = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher: multiMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    applyCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: seed.spans,
      widgetId: 'w1',
    });
    expect(root.querySelectorAll('dao-term').length).toBeGreaterThanOrEqual(2);

    // Desire only 境界体系 → keep one, remove the other (remove-only, not mixed insert).
    const onlyTail = seed.spans.filter((span) => span.text === '境界体系' || span.text === '境界');
    expect(onlyTail.length).toBeGreaterThan(0);
    const snap2 = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(snap2.status).toBe('ok');
    if (snap2.status !== 'ok') {
      return;
    }
    const removeOnly = planHighlightDiff({
      liveTerms: collectWidgetTerms(root, 'w1'),
      snapshot: snap2.snapshot,
      spans: onlyTail.map((span) => ({
        ...span,
        // Rebind to current snapshot run ids if needed.
        runId: snap2.snapshot.matchableRuns[0]?.id ?? span.runId,
      })),
      widgetId: 'w1',
    });
    // Remove-only (no insert) should stay differential.
    expect(removeOnly.mode).toBe('differential');
    if (removeOnly.mode !== 'differential') {
      return;
    }
    expect(removeOnly.insert).toHaveLength(0);
    expect(removeOnly.remove.length).toBeGreaterThan(0);
    expect(removeOnly.keep.length).toBeGreaterThan(0);

    // Force mixed: keep 林雪, plant a stale non-matching term (remove), desire missing 境界体系 (insert).
    unwrapWidgetTerms(root, 'w1');
    root.textContent = '林雪与境界体系';
    const bare = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(bare.status).toBe('ok');
    if (bare.status !== 'ok') {
      return;
    }
    const both = advanceHighlightState({
      messageId: 1,
      snapshot: bare.snapshot,
      matcher: multiMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    // Apply only 林雪.
    const linOnly = both.spans.filter((span) => span.text === '林雪');
    applyCommittedSpans({
      root,
      snapshot: bare.snapshot,
      spans: linOnly,
      widgetId: 'w1',
    });
    // Plant an extra wrong live term in the tail region (does not match desired).
    const extra = document.createElement('dao-term');
    extra.setAttribute('data-dao-widget-id', 'w1');
    extra.setAttribute('data-term-id', 'stale');
    extra.textContent = '与';
    const firstTerm = root.querySelector('dao-term');
    if (firstTerm?.nextSibling) {
      root.insertBefore(extra, firstTerm.nextSibling);
    } else {
      root.append(extra);
    }

    const mixedSnap = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(mixedSnap.status).toBe('ok');
    if (mixedSnap.status !== 'ok') {
      return;
    }
    const mixedAdvance = advanceHighlightState({
      messageId: 1,
      snapshot: mixedSnap.snapshot,
      matcher: multiMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    const mixedPlan = planHighlightDiff({
      liveTerms: collectWidgetTerms(root, 'w1'),
      snapshot: mixedSnap.snapshot,
      spans: mixedAdvance.spans,
      widgetId: 'w1',
    });
    // Stale remove + missing insert + keep → full rebuild, not partial differential.
    expect(mixedPlan).toEqual(expect.objectContaining({
      mode: 'full',
      reason: 'mixed-remove-insert',
    }));
  });

  it('remove-only differential unwraps stale terms without recreating keeps', () => {
    document.body.innerHTML = '<div id="message">林雪与林雪</div>';
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }
    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher: shortMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    expect(advanced.spans.length).toBe(2);
    applyCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: 'w1',
    });
    const terms = collectWidgetTerms(root, 'w1');
    expect(terms).toHaveLength(2);
    const keepTerm = terms[0];

    const snap2 = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(snap2.status).toBe('ok');
    if (snap2.status !== 'ok') {
      return;
    }
    const onlyFirst = [advanced.spans[0]];
    const plan = planHighlightDiff({
      liveTerms: collectWidgetTerms(root, 'w1'),
      snapshot: snap2.snapshot,
      spans: onlyFirst,
      widgetId: 'w1',
    });
    expect(plan.mode).toBe('differential');
    if (plan.mode !== 'differential') {
      return;
    }
    expect(plan.keep).toHaveLength(1);
    expect(plan.remove).toHaveLength(1);
    expect(plan.insert).toHaveLength(0);

    const applied = applyCommittedSpans({
      root,
      snapshot: snap2.snapshot,
      spans: onlyFirst,
      widgetId: 'w1',
    });
    expect(applied.status).toBe('applied');
    if (applied.status === 'applied') {
      expect(applied.createdTerms).toHaveLength(0);
    }
    expect(root.querySelectorAll('dao-term')).toHaveLength(1);
    expect(root.querySelector('dao-term')).toBe(keepTerm);
  });

  it('returns createdTerms only for newly inserted nodes on keep+insert', () => {
    document.body.innerHTML = '<div id="message">林雪说了境界体系</div>';
    const root = document.querySelector('#message')!;
    const firstSnap = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(firstSnap.status).toBe('ok');
    if (firstSnap.status !== 'ok') {
      return;
    }
    const firstAdvance = advanceHighlightState({
      messageId: 1,
      snapshot: firstSnap.snapshot,
      matcher: shortMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    const firstApply = applyCommittedSpans({
      root,
      snapshot: firstSnap.snapshot,
      spans: firstAdvance.spans,
      widgetId: 'w1',
    });
    expect(firstApply.status).toBe('applied');
    if (firstApply.status === 'applied') {
      expect(firstApply.createdTerms).toHaveLength(1);
    }
    const kept = root.querySelector('dao-term');

    const secondSnap = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(secondSnap.status).toBe('ok');
    if (secondSnap.status !== 'ok') {
      return;
    }
    const secondAdvance = advanceHighlightState({
      messageId: 1,
      previous: {
        ...firstAdvance.state,
        lastAppliedVersionToken: firstSnap.snapshot.versionToken,
        committedSpans: firstAdvance.spans,
      },
      snapshot: secondSnap.snapshot,
      matcher: multiMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    const secondApply = applyCommittedSpans({
      root,
      snapshot: secondSnap.snapshot,
      spans: secondAdvance.spans,
      widgetId: 'w1',
    });
    expect(secondApply.status).toBe('applied');
    if (secondApply.status === 'applied') {
      expect(secondApply.createdTerms.length).toBeGreaterThanOrEqual(1);
      expect(secondApply.createdTerms.every((term) => term !== kept)).toBe(true);
    }
    expect(root.querySelector('dao-term')).toBe(kept);
  });

  it('does not full-rebuild with same snapshot after differential insert failure', () => {
    document.body.innerHTML = '<div id="message">林雪出现</div>';
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }
    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher: shortMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });

    // Seed a keep term first.
    applyCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: 'w1',
    });

    // Append plain text and desire a second span that will fail via stale locator hack:
    // preferDifferential with insert that has invalid range → plan resolve fails pre-insert.
    const snap2 = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(snap2.status).toBe('ok');
    if (snap2.status !== 'ok') {
      return;
    }
    const kept = root.querySelector('dao-term');
    const invalidInsert = [
      ...advanced.spans,
      {
        runId: snap2.snapshot.matchableRuns[0]?.id ?? 'run-0',
        start: 0,
        end: 99,
        text: 'not-real',
        recordId: 'x',
      },
    ];
    const result = applyCommittedSpans({
      root,
      snapshot: snap2.snapshot,
      spans: invalidInsert,
      widgetId: 'w1',
    });
    // Pre-insert plan failure preserves keeps (no force-clean).
    expect(result.status).toBe('fallback-needed');
    if (result.status !== 'applied') {
      expect(result.termsCleaned).toBe(false);
    }
    expect(root.querySelector('dao-term')).toBe(kept);
  });

  it('falls back to full rebuild when live terms are wrong but present', () => {
    document.body.innerHTML = '<div id="message"></div>';
    const root = document.querySelector('#message')!;

    // Plant a wrong live term (mismatched record id), then snapshot the live DOM.
    const bogus = document.createElement('dao-term');
    bogus.setAttribute('data-dao-widget-id', 'w1');
    bogus.setAttribute('data-term-id', 'wrong-id');
    bogus.textContent = '林雪';
    root.replaceChildren(bogus, document.createTextNode('出现'));

    const extraction = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }
    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher: shortMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });

    const plan = planHighlightDiff({
      liveTerms: collectWidgetTerms(root, 'w1'),
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: 'w1',
    });
    expect(plan).toMatchObject({ mode: 'full', reason: 'no-reusable-live-terms' });

    const applied = applyCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: 'w1',
    });
    expect(applied.status).toBe('applied');
    expect(root.querySelector('dao-term')?.getAttribute('data-term-id')).toBe('character:林雪');
    expect(root.textContent).toBe('林雪出现');
  });
});
