import { describe, expect, it, beforeEach } from '@jest/globals';
import {
  applyCommittedSpans,
  unwrapTermElement,
  unwrapWidgetTerms,
} from './highlight-dom-applier';
import { extractNormalizedTextSnapshot } from './normalized-text-snapshot';
import { compileScanRules, DEFAULT_AUTO_INSTALL_SCAN_RULES } from './scan-rules';
import { advanceHighlightState } from './incremental-highlight-core';
import { createTermMatcher } from './term-matcher';
import type { TermIndex } from './term-index';

const scanRules = compileScanRules({
  roots: [],
  skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
});

const termIndex: TermIndex = {
  schemaVersion: 2,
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
  });
});
