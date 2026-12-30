import { describe, expect, it } from 'vitest';

import { formatAroundReplacementMarks, readRegexPattern, readRegexReplacement } from './regex-pattern';

/** Each run as its kind and text, with a capture group's number. */
const read = (source: string) => readRegexPattern(source).tokens
  .map(({ kind, text, group }) => `${kind}${group ?? ''} ${text}`);

describe('readRegexPattern', () => {
  it('numbers capture groups in the order they open', () => {
    expect(read('/((a)b)(c)/gi')).toEqual([
      'text /', 'group1 (', 'group2 (', 'text a', 'group2 )', 'text b', 'group1 )', 'group3 (', 'text c', 'group3 )', 'text /gi',
    ]);
  });

  it('reads escapes, classes and quantifiers', () => {
    expect(read(String.raw`\s*[^\]\n)]+?\u{1f600}{2,}.\p{L}`)).toEqual([
      String.raw`escape \s`, 'quantifier *', String.raw`class [^\]\n)]`, 'quantifier +?',
      String.raw`escape \u{1f600}`, 'quantifier {2,}', 'text .', String.raw`escape \p{L}`,
    ]);
  });

  it.each([
    ['an unclosed group', '(a', ['group1 (', 'text a']],
    ['an unopened group', 'a)', ['text a', 'text )']],
    ['an unclosed class', '[a(', ['class [a(']],
    ['a trailing backslash', 'a\\', ['text a', 'escape \\']],
    ['a brace that repeats nothing', '{{user}}', ['text {', 'text {', 'text user}}']],
    ['a slash without its pair', '/a', ['text /a']],
  ])('reads %s', (_case, source, tokens) => {
    expect(read(source)).toEqual(tokens);
  });
});

describe('readRegexReplacement', () => {
  const marks = (text: string, find: string) => readRegexReplacement(text, readRegexPattern(find).groups)
    .filter(({ mark }) => mark).map((part) => part.text);

  it('marks the groups the pattern has, by number or name, and the whole match', () => {
    expect(marks('$0 $1 $2 $10 $<realm> $<name> {{match}}', '(a)(?<realm>b)')).toEqual(['$0', '$1', '$2', '$<realm>', '{{match}}']);
  });

  it('keeps every character of the text', () => {
    const text = 'a$1b$9c';
    expect(readRegexReplacement(text, [null]).map((part) => part.text).join('')).toBe(text);
  });
});

it('hands a formatter no mark it could take apart', () => {
  let seen = '';
  const formatted = formatAroundReplacementMarks('dymark $<realm>={{match}}$1', (source) => {
    seen = source;
    return source.replace(/([<>={}$])/g, ' $1 ');
  });
  expect(seen).not.toMatch(/\$|\{\{/);
  expect(formatted).toBe('dymark $<realm> = {{match}}$1');
});
