import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { acceptsAgentMarkdown } from '@daoyuan/publishing/negotiation';

const otherRangeArb = fc.constantFrom(
  'text/html',
  'text/html;q=0.9',
  'application/xhtml+xml',
  'application/json;q=0.8',
  '*/*;q=0.8',
  'text/*;q=0.5',
);

const positiveQArb = fc.constantFrom('1', '1.0', '1.000', '0.9', '0.5', '0.001', '0.123');
const zeroOrInvalidQArb = fc.constantFrom('0', '0.0', '0.000', '1.001', '2', '-0.5', '0.1234', 'abc', '');

describe('RFC 9110 Accept header Markdown negotiation', () => {
  it('never triggers Markdown negotiation for headers without text/markdown (including */* and text/*)', () => {
    fc.assert(
      fc.property(fc.array(otherRangeArb, { maxLength: 6 }), (ranges) => {
        expect(acceptsAgentMarkdown(ranges.join(', '))).toBe(false);
      }),
      { numRuns: 150, seed: 20261215 },
    );
  });

  it('accepts text/markdown iff q is omitted or a valid RFC 9110 q-value > 0, regardless of casing or sibling ranges', () => {
    const mediaCaseArb = fc.constantFrom('text/markdown', 'TEXT/MARKDOWN', 'Text/Markdown');
    fc.assert(
      fc.property(
        mediaCaseArb,
        fc.array(otherRangeArb, { maxLength: 4 }),
        positiveQArb,
        zeroOrInvalidQArb,
        (media, siblings, goodQ, badQ) => {
          expect(acceptsAgentMarkdown([...siblings, media].join(', '))).toBe(true);
          expect(acceptsAgentMarkdown([...siblings, `${media}; q=${goodQ}`].join(', '))).toBe(true);
          expect(acceptsAgentMarkdown([...siblings, `${media}; Q=${goodQ}`].join(', '))).toBe(true);
          expect(acceptsAgentMarkdown([...siblings, `${media}; q=${badQ}`].join(', '))).toBe(false);
        },
      ),
      { numRuns: 200, seed: 20261216 },
    );
  });
});
