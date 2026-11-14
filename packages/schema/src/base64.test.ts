import { describe, expect, it } from 'vitest';
import {
  canonicalBase64BytesSchema,
  canonicalBase64UrlBytesSchema,
  decodeCanonicalBase64,
  decodeCanonicalBase64Url,
  encodeBase64Url,
} from '@daoyuan/schema/base64';

const utf8 = new TextEncoder();
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const RFC_4648_INPUTS = ['', 'f', 'fo', 'foo', 'foob', 'fooba', 'foobar'];

function fixtureBytes(byteLength: number): Uint8Array {
  return Uint8Array.from({ length: byteLength }, (_, index) => (index * 151 + 7) % 256);
}

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

describe('Base64URL encoding', () => {
  it('encodes the RFC 4648 test vectors without padding', () => {
    expect(RFC_4648_INPUTS.map((value) => encodeBase64Url(utf8.encode(value))))
      .toEqual(['', 'Zg', 'Zm8', 'Zm9v', 'Zm9vYg', 'Zm9vYmE', 'Zm9vYmFy']);
  });

  it('uses the URL-safe alphabet', () => {
    expect(encodeBase64Url(Uint8Array.of(0xfb, 0xff, 0xbf))).toBe('-_-_');
  });

  it('agrees with the platform encoder for every length and for inputs larger than one chunk', () => {
    for (const byteLength of [1, 2, 3, 31, 32, 33, 64, 0x8000, 0x8000 * 3 + 1]) {
      const bytes = fixtureBytes(byteLength);
      expect(encodeBase64Url(bytes)).toBe(Buffer.from(bytes).toString('base64url'));
    }
  });
});

describe('canonical Base64URL decoding', () => {
  it('round-trips every byte string, including the empty one', () => {
    for (const byteLength of [0, 1, 2, 3, 4, 31, 32, 33, 64, 0x8000 + 2]) {
      const bytes = fixtureBytes(byteLength);
      const decoded = decodeCanonicalBase64Url(encodeBase64Url(bytes));
      expect(decoded).toBeInstanceOf(Uint8Array);
      expect(decoded).toEqual(bytes);
    }
  });

  it.each([
    ['Zg==', 'padding'],
    ['Zm8=', 'padding'],
    ['abc=', 'padding'],
    ['+_-_', 'the standard alphabet'],
    ['abc+', 'the standard alphabet'],
    ['-/-_', 'the standard alphabet'],
    ['not+base64', 'the standard alphabet'],
    [' Zg', 'whitespace'],
    ['Zg\n', 'whitespace'],
    ['Zm 9v', 'whitespace'],
    ['Zm.9', 'a separator'],
    ['Zm9vé', 'a non-ASCII character'],
    ['A', 'an impossible length'],
    ['Zm9vY', 'an impossible length'],
    ['Zh', 'nonzero unused bits after one byte'],
    ['AB', 'nonzero unused bits after one byte'],
    ['ey', 'nonzero unused bits after one byte'],
    ['Zm9', 'nonzero unused bits after two bytes'],
    ['Zm9vYmF', 'nonzero unused bits after two bytes'],
  ])('rejects %j (%s)', (value) => {
    expect(decodeCanonicalBase64Url(value)).toBeNull();
  });

  it('accepts exactly one final character per value of the encoded bits', () => {
    for (const [prefix, byteLength] of [['', 1], ['A', 2]] as const) {
      const accepted = [...BASE64URL_ALPHABET]
        .filter((final) => decodeCanonicalBase64Url(`A${prefix}${final}`) !== null);
      expect(accepted).toHaveLength(byteLength === 1 ? 4 : 16);
      for (const final of accepted) {
        expect(decodeCanonicalBase64Url(`A${prefix}${final}`)).toHaveLength(byteLength);
      }
    }
  });
});

describe('canonical padded Base64 decoding', () => {
  it('decodes the RFC 4648 test vectors', () => {
    for (const value of RFC_4648_INPUTS) {
      expect(decodeCanonicalBase64(base64(utf8.encode(value)))).toEqual(utf8.encode(value));
    }
  });

  it('round-trips every byte string, including the empty one and inputs larger than one chunk', () => {
    for (const byteLength of [0, 1, 2, 3, 31, 32, 33, 64, 0x8000 * 3 + 1]) {
      const bytes = fixtureBytes(byteLength);
      const decoded = decodeCanonicalBase64(base64(bytes));
      expect(decoded).toBeInstanceOf(Uint8Array);
      expect(decoded).toEqual(bytes);
    }
  });

  it.each([
    ['Zg', 'missing padding'],
    ['Zg=', 'missing padding'],
    ['Zm8', 'missing padding'],
    ['Zg===', 'extra padding'],
    ['Zm8==', 'extra padding'],
    ['Zm9v====', 'a padding-only group'],
    ['Zm9v=', 'trailing padding after a full group'],
    ['Z=g=', 'padding before data'],
    ['=Zg=', 'padding before data'],
    ['-_-_', 'the URL alphabet'],
    ['Zm9v_w==', 'the URL alphabet'],
    [' Zm9v', 'whitespace'],
    ['Zm9v\n', 'whitespace'],
    ['Zm 9v', 'whitespace'],
    ['Zm9vé===', 'a non-ASCII character'],
    ['Zh==', 'nonzero unused bits after one byte'],
    ['AB==', 'nonzero unused bits after one byte'],
    ['Zm9=', 'nonzero unused bits after two bytes'],
  ])('rejects %j (%s)', (value) => {
    expect(decodeCanonicalBase64(value)).toBeNull();
  });

  it('accepts exactly one final character per value of the encoded bits', () => {
    for (const [prefix, padding, byteLength] of [['', '==', 1], ['A', '=', 2]] as const) {
      const accepted = [...BASE64_ALPHABET]
        .filter((final) => decodeCanonicalBase64(`A${prefix}${final}${padding}`) !== null);
      expect(accepted).toHaveLength(byteLength === 1 ? 4 : 16);
    }
  });
});

describe('fixed-length canonical schemas', () => {
  it('keeps the frozen key and signature patterns', () => {
    expect(canonicalBase64UrlBytesSchema(32).safeParse('').error?.issues[0]).toMatchObject({
      message: 'Invalid string: must match pattern /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u',
    });
    expect(canonicalBase64UrlBytesSchema(64).safeParse('').error?.issues[0]).toMatchObject({
      message: 'Invalid string: must match pattern /^[A-Za-z0-9_-]{85}[AQgw]$/u',
    });
  });

  it.each([
    ['Base64URL', canonicalBase64UrlBytesSchema, decodeCanonicalBase64Url, encodeBase64Url, BASE64URL_ALPHABET],
    ['padded Base64', canonicalBase64BytesSchema, decodeCanonicalBase64, base64, BASE64_ALPHABET],
  ] as const)('%s accepts exactly what canonical decoding accepts at that length', (
    _name,
    schemaOf,
    decode,
    encode,
    alphabet,
  ) => {
    for (const byteLength of [1, 2, 3, 4, 5, 6, 32, 64]) {
      const schema = schemaOf(byteLength);
      const encoded = encode(fixtureBytes(byteLength));
      const finalIndex = encoded.replace(/=+$/u, '').length - 1;
      for (const final of alphabet) {
        const candidate = `${encoded.slice(0, finalIndex)}${final}${encoded.slice(finalIndex + 1)}`;
        expect(schema.safeParse(candidate).success).toBe(decode(candidate) !== null);
      }
      expect(schema.safeParse(encoded).success).toBe(true);
      expect(schema.safeParse(encode(fixtureBytes(byteLength - 1))).success).toBe(false);
      expect(schema.safeParse(encode(fixtureBytes(byteLength + 1))).success).toBe(false);
      expect(schema.safeParse(`${encoded}=`).success).toBe(false);
      expect(schema.safeParse(` ${encoded}`).success).toBe(false);
    }
  });

  it('reports the caller message', () => {
    expect(canonicalBase64UrlBytesSchema(32, 'Expected a key').safeParse('Zg').error?.issues)
      .toMatchObject([{ message: 'Expected a key' }]);
    expect(canonicalBase64BytesSchema(32, 'Expected a secret').safeParse('Zg==').error?.issues)
      .toMatchObject([{ message: 'Expected a secret' }]);
  });

  it.each([0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])('rejects byte length %s', (byteLength) => {
    expect(() => canonicalBase64UrlBytesSchema(byteLength)).toThrow(RangeError);
    expect(() => canonicalBase64BytesSchema(byteLength)).toThrow(RangeError);
  });
});
