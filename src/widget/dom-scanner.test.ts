import { describe, expect, it, jest } from '@jest/globals';
import { scanElementForTerms } from './dom-scanner';
import { DEFAULT_AUTO_INSTALL_SCAN_RULES, compileScanRules } from './scan-rules';
import { createTermMatcher } from './term-matcher';
import type { TermMatcher } from './term-matcher';
import type { TermIndex } from './term-index';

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
      terms: ['林雪'],
      summary: '广寒宫圣女',
      href: 'https://daoyuan.mayuworld.com/v52/characters/%E6%9E%97%E9%9B%AA',
      embedHref: 'https://daoyuan.mayuworld.com/embed/v52/characters/%E6%9E%97%E9%9B%AA',
      priority: 10,
    },
  ],
};

function createMatcher() {
  return createTermMatcher(termIndex);
}

const scanRules = compileScanRules(DEFAULT_AUTO_INSTALL_SCAN_RULES);

describe('scanElementForTerms', () => {
  it('wraps matched text with dao-term metadata', () => {
    document.body.innerHTML = '<div id="message">林雪说话</div>';
    const root = document.querySelector('#message');

    expect(root).toBeInstanceOf(HTMLElement);
    const result = scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules });
    const term = root?.querySelector('dao-term');

    expect(result.replacementCount).toBe(1);
    expect(term).toBeInstanceOf(HTMLElement);
    expect(term?.textContent).toBe('林雪');
    expect(term?.getAttribute('data-term-id')).toBe('character:林雪');
    expect(root?.textContent).toBe('林雪说话');
  });

  it('scans span.npc-name roots with the same compiled rule set', () => {
    document.body.innerHTML = '<span id="npc" class="npc-name">林雪</span>';
    const root = document.querySelector('#npc');

    expect(root).toBeInstanceOf(HTMLElement);
    const result = scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules });

    expect(result.replacementCount).toBe(1);
    expect(root?.querySelector('dao-term')?.textContent).toBe('林雪');
  });

  it('uses the provided compiled skip rules instead of hardcoded skip defaults', () => {
    document.body.innerHTML = '<a id="message" href="#">林雪</a>';
    const root = document.querySelector('#message');
    const customScanRules = compileScanRules({
      roots: [],
      skip: [],
    });

    expect(root).toBeInstanceOf(HTMLElement);
    const result = scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules: customScanRules });

    expect(result.replacementCount).toBe(1);
    expect(root?.querySelector('dao-term')?.textContent).toBe('林雪');
  });

  it('skips interactive, code, ignored, generated, and hidden regions', () => {
    document.body.innerHTML = `
      <div id="message">
        <a href="#">林雪</a>
        <button>林雪</button>
        <code>林雪</code>
        <pre>林雪</pre>
        <kbd>林雪</kbd>
        <samp>林雪</samp>
        <textarea>林雪</textarea>
        <input value="林雪" />
        <select><option>林雪</option></select>
        <script>林雪</script>
        <style>.x { content: "林雪"; }</style>
        <noscript>林雪</noscript>
        <dao-term data-term-id="character:林雪">林雪</dao-term>
        <dao-term-popover>林雪</dao-term-popover>
        <dao-modal-frame>林雪</dao-modal-frame>
        <span data-daoyuan-term-ignore>林雪</span>
        <span aria-hidden="true">林雪</span>
      </div>
    `;
    const root = document.querySelector('#message');

    expect(root).toBeInstanceOf(HTMLElement);
    const result = scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules });

    expect(result.replacementCount).toBe(0);
    expect(root?.querySelectorAll('dao-term')).toHaveLength(1);
  });

  it('skips roots inside ignored, hidden, and interactive ancestors', () => {
    document.body.innerHTML = `
      <div id="message">
        <section data-daoyuan-term-ignore><span id="ignored-root">林雪</span></section>
        <section aria-hidden="true"><span id="hidden-root">林雪</span></section>
        <a href="#"><span id="link-root">林雪</span></a>
        <button><span id="button-root">林雪</span></button>
      </div>
    `;

    for (const rootId of ['ignored-root', 'hidden-root', 'link-root', 'button-root']) {
      const root = document.querySelector(`#${rootId}`);

      expect(root).toBeInstanceOf(HTMLElement);
      expect(scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules }).replacementCount).toBe(0);
      expect(root?.hasAttribute('data-daoyuan-term-processed')).toBe(false);
    }

    expect(document.querySelector('#message')?.querySelectorAll('dao-term')).toHaveLength(0);
  });

  it('skips dao custom element roots', () => {
    document.body.innerHTML = '<dao-term-widget id="message">林雪</dao-term-widget>';
    const root = document.querySelector('#message');

    expect(root).toBeInstanceOf(HTMLElement);
    expect(scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules }).replacementCount).toBe(0);
    expect(root?.querySelectorAll('dao-term')).toHaveLength(0);
    expect(root?.textContent).toBe('林雪');
    expect(root?.hasAttribute('data-daoyuan-term-processed')).toBe(false);
  });

  it('does not mark skipped roots as processed', () => {
    document.body.innerHTML = `
      <div id="message">
        <a id="link-root" href="#">林雪</a>
        <button id="button-root">林雪</button>
        <dao-term id="term-root" data-term-id="character:林雪">林雪</dao-term>
        <dao-term-widget id="widget-root">林雪</dao-term-widget>
        <span id="ignored-root" data-daoyuan-term-ignore>林雪</span>
        <span id="hidden-root" aria-hidden="true">林雪</span>
      </div>
    `;

    for (const rootId of ['link-root', 'button-root', 'term-root', 'widget-root', 'ignored-root', 'hidden-root']) {
      const root = document.querySelector(`#${rootId}`);

      expect(root).toBeInstanceOf(HTMLElement);
      expect(scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules }).replacementCount).toBe(0);
      expect(root?.hasAttribute('data-daoyuan-term-processed')).toBe(false);
    }
  });

  it('does not mark roots as processed when maxMatchesPerRoot prevents work', () => {
    document.body.innerHTML = '<div id="message">林雪说话</div>';
    const root = document.querySelector('#message');

    expect(root).toBeInstanceOf(HTMLElement);
    expect(scanElementForTerms(root as HTMLElement, createMatcher(), {
      scanRules,
      maxMatchesPerRoot: 0,
    }).replacementCount).toBe(0);
    expect(root?.hasAttribute('data-daoyuan-term-processed')).toBe(false);
  });

  it('stops scanning before every text node when the text node budget is reached', () => {
    document.body.innerHTML = '<div id="message"></div>';
    const root = document.querySelector('#message');
    expect(root).toBeInstanceOf(HTMLElement);
    for (let index = 0; index < 40; index += 1) {
      const span = document.createElement('span');
      span.textContent = `普通文本 ${index}`;
      root!.append(span);
    }
    const matcher: TermMatcher = {
      findMatches: jest.fn(() => []),
      getRecord: jest.fn(() => undefined),
    };

    const result = scanElementForTerms(root as HTMLElement, matcher, {
      scanRules,
      maxTextNodesPerRoot: 5,
    });

    expect(result.replacementCount).toBe(0);
    expect(matcher.findMatches).toHaveBeenCalledTimes(5);
    expect(root?.hasAttribute('data-daoyuan-term-processed')).toBe(false);
  });

  it('truncates matcher input when the text character budget is reached', () => {
    document.body.innerHTML = '<div id="message">0123456789</div>';
    const root = document.querySelector('#message');
    expect(root).toBeInstanceOf(HTMLElement);
    const matcher: TermMatcher = {
      findMatches: jest.fn(() => []),
      getRecord: jest.fn(() => undefined),
    };

    const result = scanElementForTerms(root as HTMLElement, matcher, {
      scanRules,
      maxTextCharactersPerRoot: 4,
    });

    expect(result.replacementCount).toBe(0);
    expect(matcher.findMatches).toHaveBeenCalledWith('0123', { maxMatches: 100 });
    expect(root?.hasAttribute('data-daoyuan-term-processed')).toBe(false);
  });

  it('skips contenteditable roots without marking them processed', () => {
    document.body.innerHTML = '<div id="message" contenteditable="true">林雪</div>';
    const root = document.querySelector('#message');

    expect(root).toBeInstanceOf(HTMLElement);
    expect(scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules }).replacementCount).toBe(0);
    expect(root?.querySelectorAll('dao-term')).toHaveLength(0);
    expect(root?.textContent).toBe('林雪');
    expect(root?.hasAttribute('data-daoyuan-term-processed')).toBe(false);
  });

  it('skips roots inside contenteditable ancestors without marking them processed', () => {
    document.body.innerHTML = '<section contenteditable="true"><span id="message">林雪</span></section>';
    const root = document.querySelector('#message');

    expect(root).toBeInstanceOf(HTMLElement);
    expect(scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules }).replacementCount).toBe(0);
    expect(root?.querySelectorAll('dao-term')).toHaveLength(0);
    expect(root?.textContent).toBe('林雪');
    expect(root?.hasAttribute('data-daoyuan-term-processed')).toBe(false);
  });

  it('does not mark no-match roots as processed', () => {
    document.body.innerHTML = '<div id="message">没有术语</div>';
    const root = document.querySelector('#message');

    expect(root).toBeInstanceOf(HTMLElement);
    expect(scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules }).replacementCount).toBe(0);
    expect(root?.textContent).toBe('没有术语');
    expect(root?.hasAttribute('data-daoyuan-term-processed')).toBe(false);
  });

  it('can process terms appended after an initial no-match scan', () => {
    document.body.innerHTML = '<div id="message">没有术语</div>';
    const root = document.querySelector('#message');

    expect(root).toBeInstanceOf(HTMLElement);
    expect(scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules }).replacementCount).toBe(0);
    root?.append(document.createTextNode('林雪'));

    expect(scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules }).replacementCount).toBe(1);
    expect(root?.querySelectorAll('dao-term')).toHaveLength(1);
    expect(root?.querySelector('dao-term')?.textContent).toBe('林雪');
  });

  it('does not process the same root twice', () => {
    document.body.innerHTML = '<div id="message">林雪说话</div>';
    const root = document.querySelector('#message');

    expect(root).toBeInstanceOf(HTMLElement);
    expect(scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules }).replacementCount).toBe(1);
    expect(root?.getAttribute('data-daoyuan-term-processed')).toBe('true');
    expect(scanElementForTerms(root as HTMLElement, createMatcher(), { scanRules }).replacementCount).toBe(0);
    expect(root?.querySelectorAll('dao-term')).toHaveLength(1);
  });
});
