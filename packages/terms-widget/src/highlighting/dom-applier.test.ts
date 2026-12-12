import { describe, expect, it, beforeEach } from 'vitest';
import { compareSpansForApply, unwrapTermElement, unwrapWidgetTerms } from './dom-applier';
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

const record = { ...linXueRecord, terms: ['林雪', '境界体系'] };
const matcher = matcherFor(record);
// Surrounding whitespace mirrors host markup, so restores must cope with sibling text nodes.
const fadeSegments = '\n  <span class="text_segment">林</span><span class="text_segment">雪</span>出现\n';

function withoutWhitespace(root: Element): string {
  return (root.textContent ?? '').replace(/\s+/g, '');
}

describe('dom-applier', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('applies and unwraps idempotently while preserving surrounding text', () => {
    const root = mountMessage('林雪出现');

    expect(highlight(root, matcher).applied.status).toBe('applied');
    expect(root.querySelector('dao-term')?.textContent).toBe('林雪');
    expect(root.textContent).toBe('林雪出现');

    unwrapWidgetTerms(root, widgetId);
    expect(root.querySelector('dao-term')).toBeNull();
    expect(root.textContent).toBe('林雪出现');
  });

  it('wraps multiple spans in one text node without changing host text', () => {
    const root = mountMessage('林雪境界体系林雪');
    const { advanced, applied } = highlight(root, matcher);

    expect(advanced.spans).toHaveLength(3);
    expect(applied.status).toBe('applied');
    expect(root.querySelectorAll('dao-term')).toHaveLength(3);
    expect(root.textContent).toBe('林雪境界体系林雪');
  });

  it('lifts transparent stream-fade wrappers into one dao-term without flattening', () => {
    const root = mountMessage(
      '<span class="text_segment">境</span><span class="text_segment">界</span><span class="text_segment">体系</span>',
    );

    expect(highlight(root, matcher).applied.status).toBe('applied');
    const term = root.querySelector('dao-term');
    expect(term?.textContent).toBe('境界体系');
    expect(term?.querySelectorAll('span.text_segment').length).toBeGreaterThan(0);
  });

  it('preserves light DOM children on unwrap instead of flattening to a text node', () => {
    const root = mountMessage('');
    const term = document.createElement('dao-term');
    term.setAttribute('data-dao-widget-id', widgetId);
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
    const root = mountMessage('林雪林雪林雪');
    const snapshot = snapshotOf(root);

    const applied = apply(root, snapshot, advance(snapshot, matcher).spans, { maxApplyOperationsPerMessage: 0 });

    expect(applied.status).toBe('fallback-needed');
    expect(root.querySelector('dao-term')).toBeNull();
  });

  it('rolls back all terms on mid-loop wrap failure', () => {
    const root = mountMessage('林雪与境界体系');
    const snapshot = snapshotOf(root);
    const multiMatcher = matcherFor(record, {
      ...jingJieRecord,
      title: '境界体系',
      terms: ['境界体系'],
      summary: '境界',
    });
    const { spans } = advance(snapshot, multiMatcher);
    expect(spans.length).toBeGreaterThanOrEqual(2);

    // Budget allows constructive unwrap (0 terms) + first wrap only.
    const applied = apply(root, snapshot, spans, { maxApplyOperationsPerMessage: 1 });

    expect(applied.status).toBe('fallback-needed');
    expect(root.querySelectorAll('dao-term')).toHaveLength(0);
    expect(root.textContent).toContain('林雪');
    expect(root.textContent).toContain('境界体系');
  });

  it('restores host text when insertNode fails after extractContents', () => {
    const root = mountMessage(fadeSegments);
    const snapshot = snapshotOf(root);
    const { spans } = advance(snapshot, matcher);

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
      expect(apply(root, snapshot, spans).status).toBe('fallback-needed');
      expect(root.querySelector('dao-term')).toBeNull();
      expect(withoutWhitespace(root)).toBe('林雪出现');
    } finally {
      Range.prototype.insertNode = originalInsertNode;
    }
  });

  it('restores multi-node extracted content when anchors disconnect after insert failure', () => {
    const root = mountMessage(fadeSegments);
    const snapshot = snapshotOf(root);
    const { spans } = advance(snapshot, matcher);
    expect(spans.some((span) => span.text === '林雪')).toBe(true);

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
      const before = withoutWhitespace(root);
      expect(apply(root, snapshot, spans).status).toBe('fallback-needed');
      expect(root.querySelector('dao-term')).toBeNull();
      expect(withoutWhitespace(root)).toBe(before);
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
    const root = mountMessage('甲<br>乙');
    const extracted = snapshotOf(root);

    // Fabricate multi-run spans with lexicographically inverted run ids.
    const left: CommittedTermSpan = { runId: 'run-10', start: 0, end: 1, text: '甲', recordId: 'a' };
    const right: CommittedTermSpan = { runId: 'run-2', start: 0, end: 1, text: '乙', recordId: 'b' };

    // Patch snapshot run ids so absolute offsets still resolve.
    const snapshot: NormalizedTextSnapshot = {
      ...extracted,
      matchableRuns: extracted.matchableRuns.map((run, index) => ({
        ...run,
        id: index === 0 ? 'run-10' : 'run-2',
      })),
    };

    // Descending absolute offset: run-2 (乙, later in doc) before run-10 (甲).
    expect(compareSpansForApply(snapshot, left, right)).toBeGreaterThan(0);
    expect(compareSpansForApply(snapshot, right, left)).toBeLessThan(0);
  });

  it('unwraps only and reports applied when spans are empty', () => {
    const root = mountMessage('林雪');
    const { snapshot } = highlight(root, matcher);
    expect(root.querySelector('dao-term')).not.toBeNull();

    expect(apply(root, snapshot, [])).toMatchObject({ status: 'applied', appliedSpanCount: 0 });
    expect(root.querySelector('dao-term')).toBeNull();
    expect(root.textContent).toBe('林雪');
  });

  it('completes failure cleanup even when constructive budget is tight', () => {
    const root = mountMessage('林雪林雪');
    const { snapshot, advanced } = highlight(root, matcher);
    expect(root.querySelectorAll('dao-term').length).toBeGreaterThan(0);

    // Budget of 0 cannot constructively unwrap; failure path still cleans all terms.
    const applied = apply(root, snapshot, advanced.spans, { maxApplyOperationsPerMessage: 0 });

    expect(applied.status).toBe('fallback-needed');
    expect(root.querySelectorAll('dao-term')).toHaveLength(0);
    expect(root.textContent).toBe('林雪林雪');
  });

  it('reapplies fade multi-span after snapshot-with-terms (own dao-term transparency)', () => {
    const fadeMatcher = matcherFor({ ...linXueRecord, terms: ['林雪', '广寒宫圣女'] });
    const root = mountMessage(['广', '寒', '宫', '圣', '女', '。。。。。']
      .map((text) => `<span class="text_segment">${text}</span>`)
      .join(''));

    const first = highlight(root, fadeMatcher);
    expect(first.applied.status).toBe('applied');
    expect(root.querySelector('dao-term')?.textContent).toBe('广寒宫圣女');

    // Snapshot-first re-extract must still see term text (own dao-term not a skip hit).
    const snapshot = snapshotOf(root);
    expect(snapshot.aggregateText).toContain('广寒宫圣女');

    const second = advance(snapshot, fadeMatcher, first.advanced);
    expect(apply(root, snapshot, second.spans).status).toBe('applied');
    expect(root.querySelector('dao-term')?.textContent).toBe('广寒宫圣女');
  });

  it('never wraps a span whose live text nodes were rewritten to whitespace (blank term guard)', () => {
    // Host rewrote the covered text to whitespace after the snapshot was taken.
    // The stale snapshot still claims 境界体系 across two segments; the live nodes
    // only hold whitespace. Wrapping must not produce a blank dao-term stub.
    const root = mountMessage('<span class="text_segment">  </span><span class="text_segment">  </span>');
    const [firstNode, secondNode] = [...root.querySelectorAll('span.text_segment')]
      .map((span) => span.firstChild as Text);
    const segment = (text: string, start: number, node: Text) => ({
      text,
      start,
      end: start + text.length,
      boundaryBefore: 'transparent' as const,
      boundaryAfter: 'transparent' as const,
      locator: { kind: 'text-node' as const, node },
    });

    const staleSnapshot: NormalizedTextSnapshot = {
      aggregateText: '境界体系',
      segments: [segment('境界', 0, firstNode!), segment('体系', 2, secondNode!)],
      matchableRuns: [{ id: 'run-0', text: '境界体系', start: 0, end: 4, segmentIndexes: [0, 1] }],
      versionToken: 'stale',
    };

    const applied = apply(root, staleSnapshot, [
      { runId: 'run-0', start: 0, end: 4, text: '境界体系', recordId: 'character:林雪' },
    ]);

    expect(applied.status).toBe('fallback-needed');
    expect(root.querySelector('dao-term')).toBeNull();
    // The whitespace content must be restored, never detached.
    expect(root.textContent).toBe('    ');
  });
});
