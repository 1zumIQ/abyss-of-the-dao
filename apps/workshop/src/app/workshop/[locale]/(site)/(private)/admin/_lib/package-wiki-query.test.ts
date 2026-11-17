import { describe, expect, it } from 'vitest';

import { parsePackageWikiPageQuery } from './package-wiki-query';

describe('package Wiki entries page query', () => {
  it('normalizes the search and defaults both filters', () => {
    expect(parsePackageWikiPageQuery({ q: '  云中  子 ', kind: 'character', show: 'no-page' }))
      .toEqual({ search: '云中 子', kind: 'character', show: 'no-page' });
    expect(parsePackageWikiPageQuery({})).toEqual({ search: '', kind: 'all', show: 'all' });
  });

  it.each([
    { unknown: 'value' },
    { kind: 'regex' },
    { show: 'hidden' },
    { q: ['a', 'b'] },
    { q: 'a'.repeat(129) },
  ])('rejects an invalid route query %#', (query) => {
    expect(parsePackageWikiPageQuery(query)).toBeNull();
  });
});
