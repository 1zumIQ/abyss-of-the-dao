import { Buffer } from 'node:buffer';

import { describe, expect, it } from 'vitest';

import { decodeCanonicalCursor, encodeCanonicalCursor } from '@daoyuan/schema/canonical-cursor';

const token = (text: string | Uint8Array) => Buffer.from(text).toString('base64url');

describe('canonical cursor tokens', () => {
  it('writes the unpadded Base64URL of the RFC 8785 text and reads it back', () => {
    const encoded = encodeCanonicalCursor({ b: '道渊', a: [1, null] });
    expect(encoded).toBe(token('{"a":[1,null],"b":"道渊"}'));
    expect(decodeCanonicalCursor(encoded, encoded.length)).toEqual({ a: [1, null], b: '道渊' });
  });

  it.each([
    ['an empty token', ''],
    ['a padded token', `${token('{"a":1}')}==`],
    ['text that is not JSON', token('{"a":1')],
    ['reordered keys', token('{"b":1,"a":1}')],
    ['whitespace', token('{"a": 1}')],
    ['a repeated key', token('{"a":1,"a":1}')],
    ['a byte order mark', token('\uFEFF{"a":1}')],
    ['invalid UTF-8', token(Uint8Array.of(0x22, 0xff, 0x22))],
  ])('refuses %s', (_label, value) => {
    expect(() => decodeCanonicalCursor(value, 1_024)).toThrow();
  });

  it('refuses a token longer than the reader allows', () => {
    const encoded = encodeCanonicalCursor({ a: 1 });
    expect(() => decodeCanonicalCursor(encoded, encoded.length - 1)).toThrow(TypeError);
  });
});
