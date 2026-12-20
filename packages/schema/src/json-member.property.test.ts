import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { parseJsonObjectMember } from '@daoyuan/schema/json-member';

/** The reference: the member JSON.parse keeps, or JSON.parse's rejection. */
function reference(text: string, key: string): { value: unknown } | 'rejected' {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return 'rejected';
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return 'rejected';
  return { value: Object.hasOwn(parsed, key) ? (parsed as Record<string, unknown>)[key] : undefined };
}

function read(text: string, key: string): { value: unknown } | 'rejected' {
  try {
    return { value: parseJsonObjectMember(text, key) };
  } catch (error) {
    expect(error).toBeInstanceOf(SyntaxError);
    return 'rejected';
  }
}

const keys = fc.constantFrom('world_info_settings', 'regex', 'a', 'world\u005finfo', '');
const objects = fc.dictionary(fc.oneof(keys, fc.string()), fc.jsonValue(), { maxKeys: 8 });
/** JSON texts as SillyTavern and other writers spell them, with spacing and escapes. */
const texts = fc.tuple(objects, fc.constantFrom(undefined, 2, 4, '\t')).map(([value, space]) => (
  JSON.stringify(value, null, space)
));

describe('parseJsonObjectMember', () => {
  it('reads the member JSON.parse keeps from any JSON object text', () => {
    fc.assert(fc.property(texts, keys, (text, key) => {
      expect(read(text, key)).toEqual(reference(text, key));
    }), { numRuns: 500 });
  });

  it('keeps the last of duplicate members and reads escaped keys', () => {
    const text = '{"a":1,"world\\u005finfo_settings":{"x":[1,{"y":"\\"}"}]},"a":2, "world_info_settings" : {"x":3}}';
    expect(parseJsonObjectMember(text, 'world_info_settings')).toEqual({ x: 3 });
    expect(parseJsonObjectMember(text, 'a')).toBe(2);
    expect(parseJsonObjectMember(text, 'absent')).toBeUndefined();
  });

  it('rejects exactly the texts JSON.parse rejects or that are not one object', () => {
    const corruptions = fc.tuple(texts, fc.nat(), fc.constantFrom('', '"', '\\', '\u0000', '\n', ',', '}', ']', '{', 'x', '\\x', '01', 'tru', '\ufeff'))
      .map(([text, at, insert]) => {
        const index = text.length === 0 ? 0 : at % (text.length + 1);
        return text.slice(0, index) + insert + text.slice(index + (insert === '' ? 1 : 0));
      });
    fc.assert(fc.property(corruptions, keys, (text, key) => {
      expect(read(text, key)).toEqual(reference(text, key));
    }), { numRuns: 2_000 });
    for (const text of ['[]', 'null', '"{}"', '{} {}', '{"a":1,}', '{"a" 1}', ' {"a":01}']) {
      expect(read(text, 'a')).toBe('rejected');
    }
  });

  it('skips deeply nested members without the call stack', () => {
    const depth = 200_000;
    const text = `{"deep":${'['.repeat(depth)}${']'.repeat(depth)},"wanted":{"ok":true}}`;
    expect(parseJsonObjectMember(text, 'wanted')).toEqual({ ok: true });
  });

  it('leaves no scanned text reachable through the realm RegExp state', () => {
    // The scanned document can be the size of a user's whole Regex collection.
    const read = `{"large":"${'x'.repeat(1_024)}","wanted":1}`;
    expect(parseJsonObjectMember(read, 'wanted')).toBe(1);
    expect(RegExp.input).toBe('');
    const rejected = `{"large":"${'x'.repeat(1_024)}",}`;
    expect(() => parseJsonObjectMember(rejected, 'wanted')).toThrow(SyntaxError);
    expect(RegExp.input).toBe('');
  });
});
