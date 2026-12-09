import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { openingEditableSchema, openingSchema, validateOpeningFirstText } from './contracts';

// Pieces of a first turn that the Start format rules accept or refuse.
const textArb = fc.array(fc.oneof(
  fc.constantFrom('他笑了。', '*动作*', '**重点**', '\n', ' ', '<br>', '</p>', '<!-- x -->', '```', '~~~',
    '{{user}}', '[重塑仙缘]', 'a < b > c', '\uD800', '\u{1F600}'),
  fc.string({ maxLength: 6 }),
), { maxLength: 8 }).map((parts) => parts.join(''));
const openingArb = fc.oneof(
  fc.record({ kind: fc.constant('fixed'), text: textArb }),
  fc.record({ kind: fc.constant('generated'), scene: textArb }),
  fc.record({ kind: fc.constant('fixed'), text: textArb, extra: fc.constant(1) }),
);

describe('editable openings', () => {
  it('keep every opening Start accepts, and differ from it only by the fixed first turn format rules', () => {
    fc.assert(
      fc.property(openingArb, (opening) => {
        const strict = openingSchema.safeParse(opening);
        const editable = openingEditableSchema.safeParse(opening);
        if (strict.success) {
          expect(editable).toEqual(strict);
        } else if (editable.success) {
          expect(opening.kind).toBe('fixed');
          expect(validateOpeningFirstText((opening as { text: string }).text)).not.toEqual([]);
        }
      }),
      { numRuns: 300, seed: 20261238 },
    );
  });
});
