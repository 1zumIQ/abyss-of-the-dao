import { afterEach, describe, expect, it } from 'vitest';
import { compileScanRules, DEFAULT_AUTO_INSTALL_SCAN_RULES } from './scan-rules';
import { extractNormalizedTextSnapshot } from './normalized-text-snapshot';
import { createStreamingHighlightPainter } from './streaming-painter';

const scanRules = compileScanRules({
  roots: [{ match: { type: 'selector', value: '.mes_text' }, eligibility: 'any' }],
  skip: DEFAULT_AUTO_INSTALL_SCAN_RULES.skip,
});

const originalCss = (window as unknown as { CSS?: unknown }).CSS;
const originalHighlight = (window as unknown as { Highlight?: unknown }).Highlight;

afterEach(() => {
  Object.defineProperty(window, 'CSS', { configurable: true, value: originalCss });
  Object.defineProperty(window, 'Highlight', { configurable: true, value: originalHighlight });
  document.head.querySelectorAll('[data-dao-stream-highlight-style]').forEach((node) => node.remove());
  document.body.replaceChildren();
});

describe('streaming CSS highlight painter', () => {
  it('paints transient ranges without changing the message DOM, then clears them', () => {
    const registry = new Map<string, Set<Range>>();
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: { highlights: registry },
    });
    Object.defineProperty(window, 'Highlight', {
      configurable: true,
      value: Set,
    });
    document.body.innerHTML = '<div class="mes_text">林雪与境界</div>';
    const root = document.querySelector('.mes_text')!;
    const extraction = extractNormalizedTextSnapshot(root, { scanRules });
    expect(extraction.status).toBe('ok');
    if (extraction.status !== 'ok') {
      return;
    }

    const stylesBefore = Array.from(document.styleSheets);
    const painter = createStreamingHighlightPainter({
      widgetId: 'dao-widget-1',
      root: document,
      getRecord(recordId) {
        return {
          id: recordId,
          kind: recordId.startsWith('character:') ? 'character' : 'lore',
          title: recordId,
          terms: [],
          summary: '',
          href: 'https://example.com',
          embedHref: 'https://example.com/embed',
        };
      },
    });
    const htmlBefore = root.innerHTML;

    const result = painter.paint(1, extraction.snapshot, [
      { runId: 'run-0', start: 0, end: 2, text: '林雪', recordId: 'character:林雪' },
      { runId: 'run-0', start: 3, end: 5, text: '境界', recordId: 'lore:境界' },
    ]);

    expect(result).toMatchObject({ status: 'painted' });
    expect(root.innerHTML).toBe(htmlBefore);
    expect(registry.size).toBe(2);
    expect([...registry.values()].flatMap((highlight) => (
      [...highlight].map((range) => range.toString())
    ))).toEqual(['林雪', '境界']);

    painter.clear(1);
    expect(registry.size).toBe(0);
    painter.dispose();
    expect(Array.from(document.styleSheets)).toEqual(stylesBefore);
  });

  it('reuses ranges across appends and host replacements, retiring only the removed terms', () => {
    const registry = new Map<string, Set<Range>>();
    Object.defineProperty(window, 'CSS', { configurable: true, value: { highlights: registry } });
    Object.defineProperty(window, 'Highlight', { configurable: true, value: Set });
    document.body.innerHTML = '<div class="mes_text">林雪</div>';
    const root = document.querySelector('.mes_text')!;
    const painter = createStreamingHighlightPainter({ widgetId: 'stream', root, getRecord: () => undefined });
    const paint = (...starts: number[]) => {
      const extraction = extractNormalizedTextSnapshot(root, { scanRules });
      if (extraction.status !== 'ok') throw new Error('Expected a readable message');
      painter.paint(1, extraction.snapshot, starts.map((start) => ({
        runId: 'run-0', start, end: start + 2, text: '林雪', recordId: 'character:林雪',
      })));
      return [...registry.values()].flatMap((ranges) => [...ranges]);
    };
    const [first] = paint(0);
    root.append('与林雪');
    const appended = paint(0, 3);
    expect(appended[0]).toBe(first);
    expect(appended.map(String)).toEqual(['林雪', '林雪']);
    root.textContent = '是林雪';
    const current = paint(1);
    expect(current.map(String)).toEqual(['林雪']);
    expect(current[0]!.startContainer).toBe(root.firstChild);
    painter.dispose();
  });

  it('reports unsupported when the host does not expose CSS highlights', () => {
    Object.defineProperty(window, 'CSS', { configurable: true, value: {} });
    Object.defineProperty(window, 'Highlight', { configurable: true, value: undefined });

    const painter = createStreamingHighlightPainter({
      widgetId: 'dao-widget-2',
      root: document,
      getRecord: () => undefined,
    });

    expect(painter.supported).toBe(false);
    expect(painter.paint(1, emptySnapshot(), [])).toEqual({ status: 'unsupported' });
  });
});

function emptySnapshot() {
  return {
    aggregateText: '',
    segments: [],
    matchableRuns: [],
  };
}
