import { describe, expect, it } from '@jest/globals';
import { applyCommittedSpans, unwrapWidgetTerms } from './highlight-dom-applier';
import { advanceHighlightState } from './incremental-highlight-core';
import { compileScanRules, DEFAULT_AUTO_INSTALL_SCAN_RULES } from './scan-rules';
import { extractNormalizedTextSnapshot } from './normalized-text-snapshot';
import { createTermMatcher } from './term-matcher';
import type { TermIndex } from '@/modules/catalog/terms/index';

const scanRules = compileScanRules({
  roots: DEFAULT_AUTO_INSTALL_SCAN_RULES.roots,
  skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
});

const shortTermIndex: TermIndex = {
  schemaVersion: 2,
  sourceVersion: 'v52',
  generatedAt: '2026-07-06T00:00:00.000Z',
  canonicalOrigin: 'https://daoyuan.mayuworld.com',
  assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
  appOrigin: 'https://daoyuan.mayuworld.com',
  records: [{
    id: 'character:林雪',
    kind: 'character',
    title: '林雪',
    terms: ['林雪'],
    summary: '广寒宫圣女',
    href: 'https://daoyuan.mayuworld.com/v52/characters/linxue',
    embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/linxue',
    priority: 10,
  }],
};

describe('extractNormalizedTextSnapshot', () => {
  it('merges transparent stream-fade wrappers into one matchable run', () => {
    document.body.innerHTML = `
      <div id="message">
        <span class="text_segment">境</span><span class="text_segment">界</span><span class="text_segment">体系</span>
      </div>
    `;
    const root = document.querySelector('#message')!;

    const result = extractNormalizedTextSnapshot(root, { scanRules });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') {
      return;
    }

    expect(result.snapshot.aggregateText).toBe('境界体系');
    expect(result.snapshot.matchableRuns).toHaveLength(1);
    expect(result.snapshot.matchableRuns[0].text).toBe('境界体系');
    expect(result.snapshot.segments).toHaveLength(3);
  });

  it('splits matchable runs on br and semantic hosts', () => {
    document.body.innerHTML = `
      <div id="message">前段<br>后段<em>强调</em>尾</div>
    `;
    const root = document.querySelector('#message')!;

    const result = extractNormalizedTextSnapshot(root, { scanRules });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') {
      return;
    }

    expect(result.snapshot.aggregateText).toBe('前段后段强调尾');
    expect(result.snapshot.matchableRuns.map((run) => run.text)).toEqual([
      '前段',
      '后段',
      '强调',
      '尾',
    ]);
  });

  it('does not cross links, code, or skipped regions', () => {
    document.body.innerHTML = `
      <div id="message">
        可见林雪
        <a href="#">链接林雪</a>
        <code>代码林雪</code>
        <button>按钮林雪</button>
        <pre>预格林雪</pre>
      </div>
    `;
    const root = document.querySelector('#message')!;

    const result = extractNormalizedTextSnapshot(root, { scanRules });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') {
      return;
    }

    expect(result.snapshot.aggregateText.replace(/\s+/g, '')).toBe('可见林雪');
    expect(result.snapshot.matchableRuns.some((run) => run.text.includes('链接'))).toBe(false);
  });

  it('includes light DOM text inside own dao-term hosts when widgetId matches', () => {
    document.body.innerHTML = `
      <div id="message">前<dao-term data-term-id="character:林雪" data-dao-widget-id="w1">林雪</dao-term>后</div>
    `;
    const root = document.querySelector('#message')!;

    const result = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') {
      return;
    }

    expect(result.snapshot.aggregateText).toBe('前林雪后');
    expect(result.snapshot.matchableRuns).toHaveLength(1);
  });

  it('skips foreign dao-term hosts without a matching widgetId', () => {
    document.body.innerHTML = `
      <div id="message">前<dao-term data-term-id="character:林雪">林雪</dao-term>后</div>
    `;
    const root = document.querySelector('#message')!;

    const result = extractNormalizedTextSnapshot(root, { scanRules });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') {
      return;
    }

    expect(result.snapshot.aggregateText).toBe('前后');
  });

  it('reports budget overflow without throwing', () => {
    document.body.innerHTML = '<div id="message">0123456789</div>';
    const root = document.querySelector('#message')!;

    const result = extractNormalizedTextSnapshot(root, {
      scanRules,
      budget: { maxCharactersPerSnapshot: 3 },
    });

    expect(result.status).toBe('budget-exceeded');
  });

  it('tracks character budget incrementally for fragmented text', () => {
    document.body.innerHTML = '';
    const root = document.createElement('div');
    for (let index = 0; index < 20; index += 1) {
      const span = document.createElement('span');
      span.className = 'text_segment';
      span.textContent = index % 2 === 0 ? '林雪' : '出现';
      root.append(span);
    }
    document.body.append(root);

    const originalReduce = Object.getOwnPropertyDescriptor(Array.prototype, 'reduce');
    let reduceCalls = 0;
    Object.defineProperty(Array.prototype, 'reduce', {
      configurable: true,
      value(this: unknown[], ...args: unknown[]) {
        reduceCalls += 1;
        return Reflect.apply(originalReduce?.value as (...reduceArgs: unknown[]) => unknown, this, args);
      },
    });

    try {
      const result = extractNormalizedTextSnapshot(root, { scanRules });
      expect(result.status).toBe('ok');
      expect(reduceCalls).toBe(0);
    } finally {
      if (originalReduce) {
        Object.defineProperty(Array.prototype, 'reduce', originalReduce);
      }
    }
  });

  it('keeps real ST paragraph-shaped fade segments on the optimized semantic walker', () => {
    document.body.innerHTML = '';
    const root = document.createElement('div');
    const paragraph = document.createElement('p');
    const expected: string[] = [];
    for (let index = 0; index < 1800; index += 1) {
      const span = document.createElement('span');
      span.className = 'text_segment';
      span.textContent = index % 11 === 0 ? ' ' : index % 2 === 0 ? '林' : '雪';
      paragraph.append(span);
      if (span.textContent.trim()) {
        expected.push(span.textContent);
      }
    }
    root.append(paragraph);
    document.body.append(root);

    let skipMatchCalls = 0;
    const instrumentedScanRules = {
      ...scanRules,
      skip: scanRules.skip.map((rule) => ({
        ...rule,
        matches(element: Element) {
          skipMatchCalls += 1;
          return rule.matches(element);
        },
      })),
    };
    const result = extractNormalizedTextSnapshot(root, { scanRules: instrumentedScanRules });

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.snapshot.segments).toHaveLength(expected.length);
      expect(result.snapshot.aggregateText).toBe(expected.join(''));
      expect(result.snapshot.matchableRuns.length).toBeGreaterThan(1);
    }
    // Selector work follows the handful of semantic containers, not 1.8k fade leaves.
    expect(skipMatchCalls).toBeLessThan(100);
  });

  it('applies default skip semantics to optimized text_segment leaves', () => {
    document.body.innerHTML = [
      '<div id="message"><p>',
      '<span class="text_segment">林</span>',
      '<span class="text_segment" aria-hidden="true">隐藏</span>',
      '<span class="text_segment" data-daoyuan-term-ignore>忽略</span>',
      '<span class="text_segment" contenteditable="true">编辑</span>',
      '<span class="text_segment">雪</span>',
      '</p></div>',
    ].join('');
    const root = document.querySelector('#message')!;

    const result = extractNormalizedTextSnapshot(root, { scanRules });

    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.snapshot.aggregateText).toBe('林雪');
      expect(result.snapshot.matchableRuns.map((run) => run.text)).toEqual(['林雪']);
    }
  });

  it('skips roots that match skip rules', () => {
    document.body.innerHTML = '<div id="message" contenteditable="true">林雪</div>';
    const root = document.querySelector('#message')!;

    const result = extractNormalizedTextSnapshot(root, { scanRules });
    expect(result.status).toBe('skipped');
  });

  it('forces a run split on whitespace-only text nodes between matchable content', () => {
    document.body.innerHTML = '';
    const root = document.createElement('div');
    root.id = 'message';
    root.append(document.createTextNode('林'));
    root.append(document.createTextNode(' '));
    root.append(document.createTextNode('雪'));
    document.body.append(root);

    const result = extractNormalizedTextSnapshot(root, { scanRules });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') {
      return;
    }

    expect(result.snapshot.aggregateText).toBe('林雪');
    expect(result.snapshot.matchableRuns.map((run) => run.text)).toEqual(['林', '雪']);
  });

  it('forces a run split for whitespace nested only inside a transparent host', () => {
    // Nested whitespace must promote parent nextEntryBoundary so later siblings split.
    document.body.innerHTML = '';
    const root = document.createElement('div');
    root.id = 'message';
    root.append(document.createTextNode('林'));
    const transparent = document.createElement('span');
    transparent.className = 'text_segment';
    transparent.append(document.createTextNode(' '));
    root.append(transparent);
    root.append(document.createTextNode('雪'));
    document.body.append(root);

    const result = extractNormalizedTextSnapshot(root, { scanRules });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') {
      return;
    }

    expect(result.snapshot.aggregateText).toBe('林雪');
    expect(result.snapshot.matchableRuns.map((run) => run.text)).toEqual(['林', '雪']);
  });

  it('mode:self skip does not over-skip sibling text via ancestor walk', () => {
    // mode:self on a wrapper skips that element (and its subtree when hit during walk).
    // Sibling matchable text must remain; ancestor walk must not treat mode:self like
    // closest-ancestor for unrelated nodes.
    const selfSkipRules = compileScanRules({
      roots: DEFAULT_AUTO_INSTALL_SCAN_RULES.roots,
      skip: [
        ...DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
        {
          match: { type: 'selector', value: '.self-skip-wrapper' },
          mode: 'self',
        },
      ],
    });
    document.body.innerHTML = `
      <div id="message">
        <div class="self-skip-wrapper">隐藏</div>
        <span>林雪</span>
      </div>
    `;
    const root = document.querySelector('#message')!;

    const result = extractNormalizedTextSnapshot(root, { scanRules: selfSkipRules });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') {
      return;
    }

    expect(result.snapshot.aggregateText).toBe('林雪');
    expect(result.snapshot.matchableRuns.map((run) => run.text)).toEqual(['林雪']);
  });

  it('mode:closest-ancestor skip hides descendant text', () => {
    const closestRules = compileScanRules({
      roots: DEFAULT_AUTO_INSTALL_SCAN_RULES.roots,
      skip: [
        ...DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
        {
          match: { type: 'selector', value: '.ca-skip' },
          mode: 'closest-ancestor',
        },
      ],
    });
    document.body.innerHTML = `
      <div id="message">
        <div class="ca-skip"><span>林雪</span></div>
        <span>可见</span>
      </div>
    `;
    const root = document.querySelector('#message')!;

    const result = extractNormalizedTextSnapshot(root, { scanRules: closestRules });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') {
      return;
    }

    expect(result.snapshot.aggregateText).toBe('可见');
  });

  it('splits runs on whitespace/newline between transparent text_segment spans', () => {
    document.body.innerHTML = `
      <div id="message"><span class="text_segment">林</span>
<span class="text_segment">雪</span></div>
    `;
    const root = document.querySelector('#message')!;

    const result = extractNormalizedTextSnapshot(root, { scanRules });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') {
      return;
    }

    expect(result.snapshot.aggregateText).toBe('林雪');
    expect(result.snapshot.matchableRuns.map((run) => run.text)).toEqual(['林', '雪']);
  });

  it('ignores leading and trailing whitespace-only text nodes without empty runs', () => {
    document.body.innerHTML = '';
    const root = document.createElement('div');
    root.append(document.createTextNode('  '));
    root.append(document.createTextNode('林雪'));
    root.append(document.createTextNode('\n'));
    document.body.append(root);

    const result = extractNormalizedTextSnapshot(root, { scanRules });
    expect(result.status).toBe('ok');
    if (result.status !== 'ok') {
      return;
    }

    expect(result.snapshot.aggregateText).toBe('林雪');
    expect(result.snapshot.matchableRuns).toHaveLength(1);
    expect(result.snapshot.matchableRuns[0].text).toBe('林雪');
  });

  it('keeps versionToken stable bare, after apply with terms, and after unwrap', () => {
    const matcher = createTermMatcher(shortTermIndex);
    document.body.innerHTML = '<div id="message">前林雪后</div>';
    const root = document.querySelector('#message')!;

    const bare = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(bare.status).toBe('ok');
    if (bare.status !== 'ok') {
      return;
    }

    const advanced = advanceHighlightState({
      messageId: 1,
      snapshot: bare.snapshot,
      matcher,
      mode: 'reconcile',
      maxMatches: 10,
    });
    const applied = applyCommittedSpans({
      root,
      snapshot: bare.snapshot,
      spans: advanced.spans,
      widgetId: 'w1',
    });
    expect(applied.status).toBe('applied');

    const withTerms = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(withTerms.status).toBe('ok');
    if (withTerms.status !== 'ok') {
      return;
    }

    expect(withTerms.snapshot.aggregateText).toBe(bare.snapshot.aggregateText);
    expect(withTerms.snapshot.matchableRuns.map((run) => run.text))
      .toEqual(bare.snapshot.matchableRuns.map((run) => run.text));
    expect(withTerms.snapshot.versionToken).toBe(bare.snapshot.versionToken);

    unwrapWidgetTerms(root, 'w1');
    const afterUnwrap = extractNormalizedTextSnapshot(root, { scanRules, widgetId: 'w1' });
    expect(afterUnwrap.status).toBe('ok');
    if (afterUnwrap.status !== 'ok') {
      return;
    }
    expect(afterUnwrap.snapshot.aggregateText).toBe(bare.snapshot.aggregateText);
    expect(afterUnwrap.snapshot.matchableRuns.map((run) => run.text))
      .toEqual(bare.snapshot.matchableRuns.map((run) => run.text));
    expect(afterUnwrap.snapshot.versionToken).toBe(bare.snapshot.versionToken);
  });
});
