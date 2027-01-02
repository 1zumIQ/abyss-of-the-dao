import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { matchesCardEntrySourceName } from './card-entry-name';

/** A manifest source title: one line, any other characters. */
const title = fc.string({ unit: 'grapheme', maxLength: 30 }).filter((value) => !/[\r\n]/u.test(value));
const annotations = fc.array(fc.string({ maxLength: 20 }), { minLength: 1, maxLength: 3 });
const lineBreak = fc.constantFrom('\n', '\r\n', '\r');

describe('card entry source names', () => {
  it('matches a worldbook title whatever annotation lines follow it, and a Regex name only exactly', () => {
    fc.assert(fc.property(title, annotations, lineBreak, (expected, lines, separator) => {
      const annotated = [expected, ...lines].join(separator);

      expect(matchesCardEntrySourceName('worldbook', annotated, expected)).toBe(true);
      expect(matchesCardEntrySourceName('worldbook', expected, expected)).toBe(true);
      expect(matchesCardEntrySourceName('regex', expected, expected)).toBe(true);
      expect(matchesCardEntrySourceName('regex', annotated, expected)).toBe(false);
      expect(matchesCardEntrySourceName('worldbook', null, expected)).toBe(false);
    }), { numRuns: 200, seed: 0x71_7e5 });
  });

  it('never matches a worldbook entry whose first line is another title', () => {
    fc.assert(fc.property(title, title, annotations, lineBreak, (expected, other, lines, separator) => {
      fc.pre(other !== expected);

      expect(matchesCardEntrySourceName('worldbook', [other, ...lines].join(separator), expected)).toBe(false);
    }), { numRuns: 200, seed: 0x71_7e6 });
  });
});
