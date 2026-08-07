import { describe, expect, it, beforeEach } from 'vitest';
import {
  applyCommittedSpans,
  compareSpansForApply,
  unwrapTermElement,
  unwrapWidgetTerms,
} from './highlight-dom-applier';
import { extractNormalizedTextSnapshot } from './normalized-text-snapshot';
import { compileScanRules, DEFAULT_AUTO_INSTALL_SCAN_RULES } from './scan-rules';
import { advanceHighlightState, type CommittedTermSpan } from './incremental-highlight-core';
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
      terms: ['林雪', '境界体系'],
      summary: '广寒宫圣女',
      href: 'https://daoyuan.mayuworld.com/v52/characters/linxue',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/linxue',
      priority: 10,
    },
  ],
};

const matcher = createTermMatcher(termIndex);

describe('highlight-dom-applier', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('applies and unwraps idempotently while preserving surrounding text', () => {
    document.body.innerHTML = '<div id="message">林雪出现</div>';
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }

    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher,
      mode: 'reconcile',
      maxMatches: 10,
    });

    const applied = applyCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: 'w1',
    });

    expect(applied.status).toBe('applied');
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    expect(root.textContent).toBe('林雪出现');

    unwrapWidgetTerms(root, 'w1');
    expect(root.querySelector('dao-term')).toBeNull();
    expect(root.textContent).toBe('林雪出现');
  });

  it('wraps multiple same-text-node spans with one batched text replacement', () => {
    document.body.innerHTML = '<div id="message">林雪境界体系林雪</div>';
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }

    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    expect(advanced.spans).toHaveLength(3);

    const originalInsertNode = Range.prototype.insertNode;
    const originalReplaceChild = Node.prototype.replaceChild;
    let insertNodeCalls = 0;
    let replaceChildCalls = 0;
    Range.prototype.insertNode = function insertNode(this: Range, node: Node) {
      insertNodeCalls += 1;
      return originalInsertNode.call(this, node);
    };
    Node.prototype.replaceChild = function replaceChild<T extends Node>(
      this: Node,
      newChild: Node,
      oldChild: T,
    ): T {
      replaceChildCalls += 1;
      return originalReplaceChild.call(this, newChild, oldChild) as T;
    };

    try {
      const applied = applyCommittedSpans({
        root,
        snapshot: extraction.snapshot,
        spans: advanced.spans,
        widgetId: 'w1',
      });

      expect(applied.status).toBe('applied');
      expect(root.querySelectorAll('dao-term')).toHaveLength(3);
      expect(root.textContent).toBe('林雪境界体系林雪');
      expect(insertNodeCalls).toBe(0);
      expect(replaceChildCalls).toBe(1);
    } finally {
      Range.prototype.insertNode = originalInsertNode;
      Node.prototype.replaceChild = originalReplaceChild;
    }
  });

  it('lifts transparent stream-fade wrappers into one dao-term without flattening', () => {
    document.body.innerHTML = `
      <div id="message">
        <span class="text_segment">境</span><span class="text_segment">界</span><span class="text_segment">体系</span>
      </div>
    `;
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }

    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher,
      mode: 'reconcile',
      maxMatches: 10,
    });

    const applied = applyCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: 'w1',
    });

    expect(applied.status).toBe('applied');
    const term = root.querySelector('dao-term');
    expect(term?.textContent).toBe('境界体系');
    expect(term?.querySelectorAll('span.text_segment').length).toBeGreaterThan(0);
  });

  it('preserves light DOM children on unwrap instead of flattening to a text node', () => {
    document.body.innerHTML = '<div id="message"></div>';
    const root = document.querySelector('#message')!;
    const term = document.createElement('dao-term');
    term.setAttribute('data-dao-widget-id', 'w1');
    const span = document.createElement('span');
    span.className = 'text_segment';
    span.textContent = '林雪';
    term.append(span);
    root.append(term);

    unwrapTermElement(term);
    expect(root.querySelector('dao-term')).toBeNull();
    expect(root.querySelector('span.text_segment')?.textContent).toBe('林雪');
  });

  it('enforces apply operation budgets', () => {
    document.body.innerHTML = '<div id="message">林雪林雪林雪</div>';
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }

    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher,
      mode: 'reconcile',
      maxMatches: 10,
    });

    const applied = applyCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: 'w1',
      budget: { maxApplyOperationsPerMessage: 0 },
    });

    expect(applied.status).toBe('fallback-needed');
    expect(root.querySelector('dao-term')).toBeNull();
  });

  it('rolls back all terms on mid-loop wrap failure', () => {
    document.body.innerHTML = '<div id="message">林雪与境界体系</div>';
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }

    const multiIndex: TermIndex = {
      ...termIndex,
      records: [
        termIndex.records[0],
        {
          id: 'lore:境界体系:1',
          kind: 'lore',
          title: '境界体系',
          terms: ['境界体系'],
          summary: '境界',
          href: 'https://daoyuan.mayuworld.com/v52/lore/jingjie',
          embedHref: 'https://daoyuan.mayuworld.com/embed/v52/lore/jingjie',
          priority: 20,
        },
      ],
    };
    const multiMatcher = createTermMatcher(multiIndex);
    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher: multiMatcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    expect(advanced.spans.length).toBeGreaterThanOrEqual(2);

    // Budget allows constructive unwrap (0 terms) + first wrap only.
    const applied = applyCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: 'w1',
      budget: { maxApplyOperationsPerMessage: 1 },
    });

    expect(applied.status).toBe('fallback-needed');
    expect(root.querySelectorAll('dao-term')).toHaveLength(0);
    expect(root.textContent).toContain('林雪');
    expect(root.textContent).toContain('境界体系');
  });

  it('restores host text when insertNode fails after extractContents', () => {
    document.body.innerHTML = `
      <div id="message">
        <span class="text_segment">林</span><span class="text_segment">雪</span>出现
      </div>
    `;
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }

    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher,
      mode: 'reconcile',
      maxMatches: 10,
    });

    const originalInsertNode = Range.prototype.insertNode;
    let insertCalls = 0;
    Range.prototype.insertNode = function insertNode(this: Range, node: Node) {
      insertCalls += 1;
      if (insertCalls === 1) {
        throw new Error('simulated insert failure');
      }
      return originalInsertNode.call(this, node);
    };

    try {
      const applied = applyCommittedSpans({
        root,
        snapshot: extraction.snapshot,
        spans: advanced.spans,
        widgetId: 'w1',
      });

      expect(applied.status).toBe('fallback-needed');
      expect(root.querySelector('dao-term')).toBeNull();
      expect((root.textContent ?? '').replace(/\s+/g, '')).toBe('林雪出现');
    } finally {
      Range.prototype.insertNode = originalInsertNode;
    }
  });

  it('restores multi-node extracted content when anchors disconnect after insert failure', () => {
    document.body.innerHTML = `
      <div id="message">
        <span class="text_segment">林</span><span class="text_segment">雪</span>出现
      </div>
    `;
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }

    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    expect(advanced.spans.some((span) => span.text === '林雪')).toBe(true);

    const originalInsertNode = Range.prototype.insertNode;
    const originalIsConnected = Object.getOwnPropertyDescriptor(Node.prototype, 'isConnected');
    let forceDisconnectAnchors = false;
    Object.defineProperty(Node.prototype, 'isConnected', {
      configurable: true,
      get(this: Node) {
        if (forceDisconnectAnchors && this.nodeType === Node.TEXT_NODE) {
          return false;
        }
        return originalIsConnected?.get?.call(this) ?? true;
      },
    });

    Range.prototype.insertNode = function insertNode(this: Range, _node: Node) {
      // After extract, pretend range anchors disconnected so restore must use parent/root.
      forceDisconnectAnchors = true;
      throw new Error('simulated multi-node insert failure');
    };

    try {
      const before = root.textContent?.replace(/\s+/g, '') ?? '';
      const applied = applyCommittedSpans({
        root,
        snapshot: extraction.snapshot,
        spans: advanced.spans,
        widgetId: 'w1',
      });

      expect(applied.status).toBe('fallback-needed');
      expect(root.querySelector('dao-term')).toBeNull();
      expect((root.textContent ?? '').replace(/\s+/g, '')).toBe(before);
      expect(root.textContent).toContain('林');
      expect(root.textContent).toContain('雪');
    } finally {
      Range.prototype.insertNode = originalInsertNode;
      if (originalIsConnected) {
        Object.defineProperty(Node.prototype, 'isConnected', originalIsConnected);
      }
    }
  });

  it('sorts apply order by absolute document offset, not runId lexicography', () => {
    document.body.innerHTML = '<div id="message">甲<br>乙</div>';
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }

    // Fabricate multi-run spans with lexicographically inverted run ids.
    const left: CommittedTermSpan = {
      runId: 'run-10',
      start: 0,
      end: 1,
      text: '甲',
      recordId: 'a',
    };
    const right: CommittedTermSpan = {
      runId: 'run-2',
      start: 0,
      end: 1,
      text: '乙',
      recordId: 'b',
    };

    // Patch snapshot run ids so absolute offsets still resolve.
    const snapshot = {
      ...extraction.snapshot,
      matchableRuns: extraction.snapshot.matchableRuns.map((run, index) => ({
        ...run,
        id: index === 0 ? 'run-10' : 'run-2',
      })),
    };

    // Descending absolute offset: run-2 (乙, later in doc) before run-10 (甲).
    expect(compareSpansForApply(snapshot, left, right)).toBeGreaterThan(0);
    expect(compareSpansForApply(snapshot, right, left)).toBeLessThan(0);
  });

  it('unwraps only and reports applied when spans are empty', () => {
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
      matcher,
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
      expect(cleared.appliedSpanCount).toBe(0);
    }
    expect(root.querySelector('dao-term')).toBeNull();
    expect(root.textContent).toBe('林雪');
  });

  it('completes failure cleanup even when constructive budget is tight', () => {
    document.body.innerHTML = '<div id="message">林雪林雪</div>';
    const root = document.querySelector('#message')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }

    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: extraction.snapshot,
      matcher,
      mode: 'reconcile',
      maxMatches: 10,
    });

    // Seed two terms first.
    applyCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: 'w1',
    });
    expect(root.querySelectorAll('dao-term').length).toBeGreaterThan(0);

    // Budget of 0 cannot constructively unwrap; failure path still cleans all terms.
    const applied = applyCommittedSpans({
      root,
      snapshot: extraction.snapshot,
      spans: advanced.spans,
      widgetId: 'w1',
      budget: { maxApplyOperationsPerMessage: 0 },
    });

    expect(applied.status).toBe('fallback-needed');
    expect(root.querySelectorAll('dao-term')).toHaveLength(0);
    expect(root.textContent).toBe('林雪林雪');
  });

  it('reapplies fade multi-span after snapshot-with-terms (own dao-term transparency)', () => {
    const shortMatcher = createTermMatcher({
      ...termIndex,
      records: [{
        ...termIndex.records[0],
        terms: ['林雪', '广寒宫圣女'],
      }],
    });
    document.body.innerHTML = `<div id="message">${[
      '<span class="text_segment">广</span>',
      '<span class="text_segment">寒</span>',
      '<span class="text_segment">宫</span>',
      '<span class="text_segment">圣</span>',
      '<span class="text_segment">女</span>',
      '<span class="text_segment">。。。。。</span>',
    ].join('')}</div>`;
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
    expect(root.querySelector('dao-term')?.textContent).toBe('广寒宫圣女');

    // Snapshot-first re-extract must still see term text (own dao-term not a skip hit).
    const secondSnap = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(secondSnap.status).toBe('ok');
    if (secondSnap.status !== 'ok') {
      return;
    }
    expect(secondSnap.snapshot.aggregateText).toContain('广寒宫圣女');

    const secondAdvance = advanceHighlightState({
      messageId: 1,
      previous: {
        ...firstAdvance.state,
        lastAppliedVersionToken: firstSnap.snapshot.versionToken,
        committedSpans: firstAdvance.spans,
      },
      snapshot: secondSnap.snapshot,
      matcher: shortMatcher,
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
    expect(root.querySelector('dao-term')?.textContent).toBe('广寒宫圣女');
  });

  it('never wraps a span whose live text nodes were rewritten to whitespace (blank term guard)', () => {
    // Host rewrote the covered text to whitespace after the snapshot was taken.
    // The stale snapshot still claims 境界体系 across two segments; the live nodes
    // only hold whitespace. Wrapping must not produce a blank dao-term stub.
    document.body.innerHTML = [
      '<div id="message">',
      '<span class="text_segment">  </span>',
      '<span class="text_segment">  </span>',
      '</div>',
    ].join('');
    const root = document.querySelector('#message')!;
    const firstNode = root.querySelectorAll('span.text_segment')[0]!.firstChild as Text;
    const secondNode = root.querySelectorAll('span.text_segment')[1]!.firstChild as Text;

    const staleSnapshot = {
      aggregateText: '境界体系',
      segments: [
        {
          text: '境界',
          start: 0,
          end: 2,
          boundaryBefore: 'transparent' as const,
          boundaryAfter: 'transparent' as const,
          locator: { kind: 'text-node' as const, node: firstNode },
        },
        {
          text: '体系',
          start: 2,
          end: 4,
          boundaryBefore: 'transparent' as const,
          boundaryAfter: 'transparent' as const,
          locator: { kind: 'text-node' as const, node: secondNode },
        },
      ],
      matchableRuns: [{
        id: 'run-0',
        text: '境界体系',
        start: 0,
        end: 4,
        segmentIndexes: [0, 1],
      }],
      versionToken: 'stale',
    };

    const applied = applyCommittedSpans({
      root,
      snapshot: staleSnapshot,
      spans: [{ runId: 'run-0', start: 0, end: 4, text: '境界体系', recordId: 'character:林雪' }],
      widgetId: 'w1',
    });

    expect(applied.status).toBe('fallback-needed');
    expect(root.querySelector('dao-term')).toBeNull();
    // The whitespace content must be restored, never detached.
    expect(root.textContent).toBe('    ');
  });
});
