import { afterEach, describe, expect, it } from 'vitest';
import { compileScanRules, DEFAULT_AUTO_INSTALL_SCAN_RULES } from './scan-rules';
import { extractNormalizedTextSnapshot } from './normalized-text-snapshot';
import { createStreamingHighlightPainter } from './streaming-highlight-painter';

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
    const registry = new Map<string, FakeHighlight>();
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: { highlights: registry },
    });
    Object.defineProperty(window, 'Highlight', {
      configurable: true,
      value: FakeHighlight,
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

    expect(result).toMatchObject({ status: 'painted', paintedSpanCount: 2 });
    expect(root.innerHTML).toBe(htmlBefore);
    expect(root.querySelector('dao-term')).toBeNull();
    expect(registry.size).toBe(2);
    expect([...registry.values()].flatMap((highlight) => (
      highlight.ranges.map((range) => range.toString())
    ))).toEqual(['林雪', '境界']);

    painter.clear(1);
    expect(registry.size).toBe(0);
    painter.dispose();
    expect(Array.from(document.styleSheets)).toEqual(stylesBefore);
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

class FakeHighlight {
  readonly ranges: Range[] = [];

  add(range: Range): this {
    this.ranges.push(range);
    return this;
  }
}

function emptySnapshot() {
  return {
    aggregateText: '',
    segments: [],
    matchableRuns: [],
    versionToken: 'empty',
  };
}
