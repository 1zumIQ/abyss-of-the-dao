import * as z from 'zod';

const COMMON_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const URL_ALPHABET = COMMON_ALPHABET + '-_';

function decodingTable(alphabet: string): Int8Array {
  const table = new Int8Array(128).fill(-1);
  for (let i = 0; i < alphabet.length; i++) table[alphabet.charCodeAt(i)] = i;
  return table;
}

const BASE64 = decodingTable(COMMON_ALPHABET + '+/');
const BASE64URL = decodingTable(URL_ALPHABET);

/** Unpadded RFC 4648 §5 Base64URL of the bytes. */
export function encodeBase64Url(bytes: Uint8Array): string {
  let encoded = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const bits = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    encoded += URL_ALPHABET[bits >>> 18] + URL_ALPHABET[(bits >>> 12) & 63]
      + URL_ALPHABET[(bits >>> 6) & 63] + URL_ALPHABET[bits & 63];
  }
  if (i < bytes.length) {
    const bits = (bytes[i] << 8) | (bytes[i + 1] ?? 0);
    encoded += URL_ALPHABET[bits >>> 10] + URL_ALPHABET[(bits >>> 4) & 63];
    if (i + 1 < bytes.length) encoded += URL_ALPHABET[(bits << 2) & 63];
  }
  return encoded;
}

/** Decode the data characters. The caller has already checked the padding and length. */
function decode(value: string, length: number, table: Int8Array): Uint8Array<ArrayBuffer> | null {
  const bytes = new Uint8Array(Math.floor(length * 3 / 4));
  const full = length - length % 4;
  let offset = 0;
  for (let i = 0; i < full; i += 4) {
    const a = value.charCodeAt(i);
    const b = value.charCodeAt(i + 1);
    const c = value.charCodeAt(i + 2);
    const d = value.charCodeAt(i + 3);
    if ((a | b | c | d) >= 128) return null;
    const x = table[a], y = table[b], z = table[c], w = table[d];
    if ((x | y | z | w) < 0) return null;
    bytes[offset++] = (x << 2) | (y >>> 4);
    bytes[offset++] = (y << 4) | (z >>> 2);
    bytes[offset++] = (z << 6) | w;
  }
  if (full !== length) {
    const x = table[value.charCodeAt(full)] ?? -1;
    const y = table[value.charCodeAt(full + 1)] ?? -1;
    if ((x | y) < 0) return null;
    bytes[offset++] = (x << 2) | (y >>> 4);
    if (length - full === 2) {
      if ((y & 15) !== 0) return null;
    } else {
      const z = table[value.charCodeAt(full + 2)] ?? -1;
      if (z < 0 || (z & 3) !== 0) return null;
      bytes[offset] = (y << 4) | (z >>> 2);
    }
  }
  return bytes;
}

/** The bytes whose padded RFC 4648 §4 Base64 is exactly `value`, or null. */
export function decodeCanonicalBase64(value: string): Uint8Array<ArrayBuffer> | null {
  let length = value.length;
  if (length % 4 !== 0) return null;
  if (value.endsWith('=')) length -= value.endsWith('==') ? 2 : 1;
  return decode(value, length, BASE64);
}

/** The bytes whose unpadded RFC 4648 §5 Base64URL is exactly `value`, or null. */
export function decodeCanonicalBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  return value.length % 4 === 1 ? null : decode(value, value.length, BASE64URL);
}

// By the number of bytes in the final, partial group: the final characters
// whose unused low bits are zero, and the padding that completes the group.
const CANONICAL_FINAL_CHARACTERS = ['', '[AQgw]', '[AEIMQUYcgkosw048]'] as const;
const PADDING = ['', '==', '='] as const;

function canonicalBytesSchema(
  byteLength: number,
  alphabet: '[A-Za-z0-9+/]' | '[A-Za-z0-9_-]',
  padded: boolean,
  message: string | undefined,
) {
  if (!Number.isSafeInteger(byteLength) || byteLength < 1) {
    throw new RangeError('Base64 byte length must be a positive safe integer');
  }
  const partialGroupBytes = byteLength % 3;
  const leadingCharacters = Math.floor(byteLength / 3) * 4 + partialGroupBytes;
  const final = CANONICAL_FINAL_CHARACTERS[partialGroupBytes];
  const padding = padded ? PADDING[partialGroupBytes] : '';
  return z.string().regex(
    new RegExp(`^${alphabet}{${leadingCharacters}}${final}${padding}$`, 'u'),
    message,
  );
}

/**
 * Exactly the canonical padded Base64 encodings of `byteLength` bytes, as one
 * regular expression that `decodeCanonicalBase64` agrees with.
 */
export function canonicalBase64BytesSchema(byteLength: number, message?: string) {
  return canonicalBytesSchema(byteLength, '[A-Za-z0-9+/]', true, message);
}

/**
 * Exactly the canonical unpadded Base64URL encodings of `byteLength` bytes, as
 * one regular expression that `decodeCanonicalBase64Url` agrees with.
 */
export function canonicalBase64UrlBytesSchema(byteLength: number, message?: string) {
  return canonicalBytesSchema(byteLength, '[A-Za-z0-9_-]', false, message);
}
