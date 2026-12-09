import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { catalogSearchDocumentSchema } from '@daoyuan/search/contracts';
import { projectSearchDocument } from '@daoyuan/search/document';

// Full-width, compatibility, case-folding and combining forms that NFKC and
// lowercasing rewrite, mixed with Chinese the pinyin fields derive from.
const textArb = fc.array(
  fc.oneof(
    fc.constantFrom('林雪', '道渊', '玉灵宫', '长', '行', 'Ａｂ', 'İ', 'ß', 'ﬁ', 'Σ', 'é', '①', '㎏', ' ', '　', '·', '😀', 'ǚ'),
    fc.string({ maxLength: 4, unit: 'grapheme' }),
  ),
  { maxLength: 6 },
).map((parts) => parts.join(''));

describe('search document projection', () => {
  it('always yields a document the persisted search schema admits', () => {
    fc.assert(
      fc.property(
        textArb,
        fc.array(textArb, { maxLength: 4 }),
        fc.array(textArb, { maxLength: 4 }),
        textArb,
        (title, aliases, keywords, content) => {
          const document = projectSearchDocument({ key: 'lore:1', title, aliases, keywords, content });
          fc.pre(document.title !== '');
          const admitted = catalogSearchDocumentSchema.safeParse(document);
          expect(admitted.success ? [] : admitted.error.issues.map(({ path }) => path.join('.'))).toEqual([]);
        },
      ),
      { numRuns: 200, seed: 20261213 },
    );
  });

  it('projects an already projected document to itself', () => {
    fc.assert(
      fc.property(textArb, fc.array(textArb, { maxLength: 4 }), fc.array(textArb, { maxLength: 4 }), textArb, (title, aliases, keywords, content) => {
        const once = projectSearchDocument({ key: 'lore:1', title, aliases, keywords, content });
        expect(projectSearchDocument(once)).toEqual(once);
      }),
      { numRuns: 200, seed: 20261214 },
    );
  });
});
