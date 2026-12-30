import fc from 'fast-check';
import { expect, it } from 'vitest';

import { readRegexPattern, readRegexReplacement } from './regex-pattern';

const runs = { seed: 20261229, numRuns: 300 } as const;
const pieces = fc.array(fc.oneof(
  fc.constantFrom('(', ')', '(?:', '(?<a>', '(?<', '(?', '[', ']', '\\', '\\u{', '{', '}', '{2,}', '*', '+?', '/', '|', '$1', '$<a>', '{{match}}', '\n'),
  fc.string({ unit: 'binary', maxLength: 3 }),
), { maxLength: 24 }).map((parts) => parts.join(''));

it('reads any text without losing a character', () => {
  fc.assert(fc.property(pieces, (source) => {
    expect(readRegexPattern(source).tokens.map(({ text }) => text).join('')).toBe(source);
  }), runs);
});

it('reads an unclosed name, property or class of any length in one pass', () => {
  const units = ['\\p{a', '\\k<a', '(?<a', '[a', '\\u{1', '{1', '(?i-', '$<a', '$<$', '/a'];
  fc.assert(fc.property(fc.constantFrom(...units), fc.constantFrom('', '/'), (unit, start) => {
    const source = start + unit.repeat(40_000);
    expect(readRegexPattern(source).tokens.map(({ text }) => text).join('') === source).toBe(true);
    expect(readRegexReplacement(source, ['a']).map((part) => part.text).join('') === source).toBe(true);
  }), { ...runs, numRuns: 20 });
}, 20_000);

/** Valid patterns: groups of every kind inside and beside each other, between text that only looks like one. */
const { pattern } = fc.letrec<{ pattern: string; piece: string }>((tie) => ({
  pattern: fc.array(tie('piece'), { maxLength: 4 }).map((parts) => parts.join('')),
  piece: fc.oneof(
    { maxDepth: 5, depthSize: 'medium' },
    fc.constantFrom('a', '|', '\\(', '\\)', '\\\\', '[(]', '[^)\\]]', '\\d', 'b+?', 'c{2,}', '{'),
    fc.tuple(fc.constantFrom('(', '(', '(?<n>', '(?:', '(?=', '(?!', '(?<=', '(?<!'), tie('pattern'), fc.constantFrom('', '?'))
      // A lookbehind takes no quantifier.
      .map(([open, body, quantifier]) => `${open}${body})${open.startsWith('(?<') && open !== '(?<n>' ? '' : quantifier}`),
  ),
}));

it('counts the groups of a valid pattern as the engine does', () => {
  fc.assert(fc.property(pattern, (body) => {
    // Names are unique within a pattern.
    let names = 0;
    const source = body.replaceAll('<n>', () => `<n${names++}>`);
    const { groups } = readRegexPattern(source);
    const match = new RegExp(`(?:${source})|`).exec('')!;
    expect(groups).toHaveLength(match.length - 1);
    expect(groups.filter((name) => name !== null)).toEqual(Object.keys(match.groups ?? {}));
  }), runs);
});

it('splits any replacement without losing a character', () => {
  fc.assert(fc.property(pieces, (text) => {
    expect(readRegexReplacement(text, ['a']).map((part) => part.text).join('')).toBe(text);
  }), runs);
});
