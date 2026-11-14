import { z } from 'zod';

const BINARY_STRING_CHUNK_BYTES = 0x8000;
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/u;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]*$/u;

/** Padded RFC 4648 §4 Base64 of the bytes. */
function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += BINARY_STRING_CHUNK_BYTES) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + BINARY_STRING_CHUNK_BYTES));
  }
  return btoa(binary);
}

function bytesOfBinaryString(binary: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

/** Unpadded RFC 4648 §5 Base64URL of the bytes. */
export function encodeBase64Url(bytes: Uint8Array): string {
  return encodeBase64(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

/**
 * The bytes whose padded RFC 4648 §4 Base64 is exactly `value`, or null.
 * Missing or extra padding, the URL alphabet, whitespace and nonzero unused
 * bits in the final character are rejected, so each byte string has one
 * accepted encoding. The empty string encodes no bytes.
 */
export function decodeCanonicalBase64(value: string): Uint8Array<ArrayBuffer> | null {
  if (value.length % 4 !== 0 || !BASE64_PATTERN.test(value)) return null;
  const bytes = bytesOfBinaryString(atob(value));
  return encodeBase64(bytes) === value ? bytes : null;
}

/**
 * The bytes whose unpadded Base64URL is exactly `value`, or null. Padding, the
 * standard alphabet, whitespace, impossible lengths and nonzero unused bits in
 * the final character are rejected, so each byte string has one accepted
 * encoding. The empty string encodes no bytes.
 */
export function decodeCanonicalBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  if (!BASE64URL_PATTERN.test(value) || value.length % 4 === 1) return null;
  const bytes = bytesOfBinaryString(atob(
    value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat((4 - (value.length % 4)) % 4),
  ));
  return encodeBase64Url(bytes) === value ? bytes : null;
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
