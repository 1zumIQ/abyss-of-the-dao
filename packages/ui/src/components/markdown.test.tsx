import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Markdown } from './markdown';

const table = (columns: number, rows: number) => (
  `${'|h'.repeat(columns)}|\n${'|-'.repeat(columns)}|\n${'|x\n'.repeat(rows)}`
);
const cellCount = (source: string) => (
  renderToStaticMarkup(<Markdown skipHtml source={source} />).match(/<t[dh][ >]/g)?.length
);

describe('Markdown nesting', () => {
  it.each([
    ['quotes', '>', ''], ['lists', '- ', ''], ['emphasis', '*_', '_*'],
  ])('shows the words of %s nested too deep to draw', (_, opening, closing) => {
    const source = `${opening.repeat(6_000)}deep${closing.repeat(6_000)}\n\nafter`;
    const html = renderToStaticMarkup(<Markdown skipHtml source={source} />);

    expect(html).toContain('deep');
    expect(html).toContain('after');
  });
});

describe('Markdown tables', () => {
  it('fills short rows up to the header', () => {
    expect(cellCount(table(3, 2))).toBe(3 * 3);
  });

  it('keeps a table that would fill up to too many cells as its author wrote it', () => {
    expect(cellCount(table(500, 1_000))).toBe(500 + 1_000);
  });

  it('counts all tables of a text together', () => {
    const tables = Array.from({ length: 20 }, () => table(100, 100)).join('\n');

    expect(cellCount(tables)).toBeLessThan(25_000);
  });
});
