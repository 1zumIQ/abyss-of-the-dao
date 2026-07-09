import { describe, expect, it } from '@jest/globals';
import { compileScanRules, DEFAULT_AUTO_INSTALL_SCAN_RULES } from './scan-rules';
import { extractNormalizedTextSnapshot } from './normalized-text-snapshot';

const scanRules = compileScanRules({
  roots: DEFAULT_AUTO_INSTALL_SCAN_RULES.roots,
  skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
});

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

  it('skips roots that match skip rules', () => {
    document.body.innerHTML = '<div id="message" contenteditable="true">林雪</div>';
    const root = document.querySelector('#message')!;

    const result = extractNormalizedTextSnapshot(root, { scanRules });
    expect(result.status).toBe('skipped');
  });
});
