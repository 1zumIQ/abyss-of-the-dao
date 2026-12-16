import { describe, expect, it } from 'vitest';

import { reviewEffectiveChanges } from './effective-changes';

describe('reviewEffectiveChanges', () => {
  it('reports nothing for an identical result', () => {
    expect(reviewEffectiveChanges({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toEqual([]);
  });

  it('walks objects member by member in code-unit order', () => {
    expect(reviewEffectiveChanges(
      { worldbook: { content: 'old', keys: ['a'] }, removed: true },
      { worldbook: { content: 'new', keys: ['a'], depth: 4 } },
    )).toEqual([
      { kind: 'removed', pointer: '/removed', before: true },
      { kind: 'changed', pointer: '/worldbook/content', before: 'old', after: 'new' },
      { kind: 'added', pointer: '/worldbook/depth', after: 4 },
    ]);
  });

  it('reports a changed list as one value, as the version diff does', () => {
    expect(reviewEffectiveChanges({ images: [{ url: 'a' }] }, { images: [{ url: 'a' }, { url: 'b' }] })).toEqual([
      { kind: 'changed', pointer: '/images', before: [{ url: 'a' }], after: [{ url: 'a' }, { url: 'b' }] },
    ]);
  });

  it('escapes member names in pointers', () => {
    expect(reviewEffectiveChanges({ data: { 'a/b~c': 1 } }, { data: { 'a/b~c': 2 } })).toEqual([
      { kind: 'changed', pointer: '/data/a~1b~0c', before: 1, after: 2 },
    ]);
  });

  it('reports a replaced root as one change', () => {
    expect(reviewEffectiveChanges('old', 'new')).toEqual([{ kind: 'changed', pointer: '', before: 'old', after: 'new' }]);
  });
});
