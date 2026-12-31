import { describe, expect, it } from 'vitest';

import { CODE_PAGE_LENGTH, codePages } from './code-pages';

const half = 'x'.repeat(CODE_PAGE_LENGTH / 2);

describe('codePages', () => {
  it('keeps short code on one page', () => {
    expect(codePages('a\nb')).toEqual([{ source: 'a\nb', startLine: 1 }]);
  });

  it('cuts at line ends and numbers each page from its own first line', () => {
    expect(codePages(`one\n${half}\n${half}\nfour`)).toEqual([
      { source: `one\n${half}`, startLine: 1 },
      { source: `${half}\nfour`, startLine: 3 },
    ]);
  });

  it('cuts inside a line that is longer than a page and keeps its number', () => {
    expect(codePages(`${half}${half}rest\nend`)).toEqual([
      { source: `${half}${half}`, startLine: 1 },
      { source: 'rest\nend', startLine: 1 },
    ]);
  });

  it('never cuts through a surrogate pair', () => {
    expect(codePages(`${half}${half.slice(1)}😀de`)).toMatchObject([
      { source: `${half}${half.slice(1)}` }, { source: '😀de' },
    ]);
  });
});
