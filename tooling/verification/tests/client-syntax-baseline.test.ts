import { describe, expect, it } from 'vitest';

import { findClientSyntaxViolations } from '../compatibility/client-syntax-baseline';

describe('client syntax baseline', () => {
  it('accepts ES2022 syntax, including RegExp lookbehind', () => {
    expect(findClientSyntaxViolations([{
      fileName: 'markdown.js',
      code: 'export const email = /(?<=^|\\s|\\p{P})([-.\\w+]+)@/gu; class A { static { this.b = 1; } #c = 2; }',
    }])).toEqual([]);
  });

  it('reports each chunk that needs newer syntax', () => {
    const violations = findClientSyntaxViolations([
      { fileName: 'ok.js', code: 'export const ok = 1;' },
      { fileName: 'set-notation.js', code: 'export const word = /[\\p{L}--\\p{Lu}]/v;' },
      { fileName: 'duplicate-groups.js', code: 'export const date = /(?<y>\\d{4})|(?<y>\\d{2})/;' },
    ]);

    expect(violations).toHaveLength(2);
    expect(violations[0]).toMatch(/^set-notation\.js: /);
    expect(violations[1]).toMatch(/^duplicate-groups\.js: /);
  });
});
