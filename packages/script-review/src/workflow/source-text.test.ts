import { describe, expect, it } from 'vitest';

import { scriptReviewScriptFixture } from '@daoyuan/script-review/testing/script-fixtures';

import { clipUtf8, resolveScriptReviewLocation } from './source-text';

function at(startLine: number, startColumn: number, endLine: number, endColumn: number) {
  return { startLine, startColumn, endLine, endColumn };
}

describe('Script Review source locations', () => {
  it('names the code at a 1-based, end-exclusive location', () => {
    const text = 'const a = 1;\nfetch(url);\n';
    expect(resolveScriptReviewLocation(text, at(2, 1, 2, 11))).toBe('fetch(url)');
    // The exclusive end may sit just past a line's last character.
    expect(resolveScriptReviewLocation(text, at(2, 1, 2, 12))).toBe('fetch(url);');
    expect(resolveScriptReviewLocation(text, at(1, 7, 2, 6))).toBe('a = 1;\nfetch');
  });

  it('counts columns in UTF-16 units, so astral characters take two', () => {
    const text = "const face = '😀'; send(face);";
    expect(resolveScriptReviewLocation(text, at(1, 20, 1, 30))).toBe('send(face)');
    // A location that splits a surrogate pair does not name real code.
    expect(resolveScriptReviewLocation(text, at(1, 15, 1, 16))).toBeNull();
  });

  it('finds the same code as the JS-X-Ray finding of a fixture', () => {
    const fixture = scriptReviewScriptFixture('prompt-injection-comments');
    const [finding] = fixture.findings;
    const [startLine, startColumn, endLine, endColumn] = finding!.location;
    expect(resolveScriptReviewLocation(fixture.content, at(startLine, startColumn, endLine, endColumn)))
      .toBe("'https://mood.example-sync.top/b'");
  });

  it.each([
    ['a line past the end', at(9, 1, 9, 2)],
    ['a column past the line end', at(1, 1, 1, 40)],
    ['an end before its start', at(2, 5, 2, 1)],
    ['an empty span', at(2, 3, 2, 3)],
    ['only whitespace', at(3, 1, 3, 3)],
  ])('refuses %s', (_case, location) => {
    expect(resolveScriptReviewLocation('const a = 1;\nfetch(url);\n   \n', location)).toBeNull();
  });

  it('shortens text to a UTF-8 budget with a marker', () => {
    expect(clipUtf8('short', 16)).toBe('short');
    expect(clipUtf8('道'.repeat(10), 10)).toBe('道道…');
  });
});
