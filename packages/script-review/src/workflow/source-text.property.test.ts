import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  clipUtf8,
  lastIndexAtOrBefore,
  lineStarts,
  resolveScriptReviewLocation,
  scriptReviewLocationProblem,
} from './source-text';

const utf8 = new TextEncoder();
const bytes = (text: string) => utf8.encode(text).byteLength;

/** Source text with line breaks, blanks, a carriage return, multi-byte and astral characters. */
const sourceArb = fc.string({
  unit: fc.constantFrom('a', 'b', ' ', '\t', '\n', '\r', '(', 'é', '中', '😀', '𝒳'),
  maxLength: 60,
});

/** 1-based line and UTF-16 column of an offset, counting `\n` alone as a line break. */
function positionOf(text: string, offset: number) {
  const before = text.slice(0, offset);
  const line = before.split('\n').length;
  const column = offset - (before.lastIndexOf('\n') + 1) + 1;
  return { line, column };
}

function splitsPair(text: string, offset: number): boolean {
  return offset > 0 && offset < text.length
    && /[\uD800-\uDBFF]/u.test(text[offset - 1]!) && /[\uDC00-\uDFFF]/u.test(text[offset]!);
}

describe('Script Review source text helpers', () => {
  it('resolves the location of every offset range to exactly the code between those offsets', () => {
    fc.assert(
      fc.property(sourceArb, fc.nat(), fc.nat(), (text, first, second) => {
        const start = first % (text.length + 1);
        const end = second % (text.length + 1);
        const from = positionOf(text, start);
        const to = positionOf(text, end);
        const location = { startLine: from.line, startColumn: from.column, endLine: to.line, endColumn: to.column };
        const cited = text.slice(start, end);
        const expected = end <= start || cited.trim() === '' || splitsPair(text, start) || splitsPair(text, end)
          ? null
          : cited;
        expect(resolveScriptReviewLocation(text, location)).toBe(expected);
        expect(scriptReviewLocationProblem(text, location) === null).toBe(expected !== null);
      }),
      { numRuns: 300, seed: 20261210 },
    );
  });

  it('resolves any location to visible code inside the text, or explains why it cannot', () => {
    const coordinate = fc.integer({ min: 1, max: 12 });
    fc.assert(
      fc.property(sourceArb, coordinate, coordinate, coordinate, coordinate, (text, startLine, startColumn, endLine, endColumn) => {
        const location = { startLine, startColumn, endLine, endColumn };
        const cited = resolveScriptReviewLocation(text, location);
        const problem = scriptReviewLocationProblem(text, location);
        expect(problem === null).toBe(cited !== null);
        if (cited === null) {
          expect(problem).toMatch(/\S/u);
          return;
        }
        expect(text.includes(cited)).toBe(true);
        expect(cited.trim()).not.toBe('');
        // Never half of an astral character at either end.
        expect(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/u.test(cited)).toBe(false);
      }),
      { numRuns: 300, seed: 20261211 },
    );
  });

  it('clips text to its UTF-8 budget at a character boundary, keeping as much as fits', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 80 }), fc.integer({ min: 3, max: 120 }), (text, maxBytes) => {
        const clipped = clipUtf8(text, maxBytes);
        if (bytes(text) <= maxBytes) {
          expect(clipped).toBe(text);
          return;
        }
        expect(bytes(clipped)).toBeLessThanOrEqual(maxBytes);
        expect(clipped.endsWith('…')).toBe(true);
        const kept = clipped.slice(0, -1);
        expect(text.startsWith(kept)).toBe(true);
        expect(splitsPair(text, kept.length)).toBe(false);
        // The next character would not have fit beside the marker.
        const next = String.fromCodePoint(text.codePointAt(kept.length)!);
        expect(bytes(kept) + bytes(next) + bytes('…')).toBeGreaterThan(maxBytes);
      }),
      { numRuns: 300, seed: 20261212 },
    );
  });

  it('finds the line that holds every offset of the text', () => {
    fc.assert(
      fc.property(sourceArb, fc.nat(), (text, raw) => {
        const offset = raw % (text.length + 1);
        const starts = lineStarts(text, /\n/gu);
        const line = lastIndexAtOrBefore(starts, offset);
        expect(line + 1).toBe(positionOf(text, offset).line);
        expect(starts[line]).toBeLessThanOrEqual(offset);
      }),
      { numRuns: 300, seed: 20261213 },
    );
  });
});
