import { decodeCanonicalBase64Url, encodeBase64Url } from '@daoyuan/schema/base64';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

/**
 * A pagination cursor as one URL token: unpadded Base64URL of the UTF-8 RFC
 * 8785 text of a JSON value. Each value has one spelling, so a reader can
 * refuse every other one. Each cursor's owner keeps its schema and its errors.
 */
export function encodeCanonicalCursor(value: unknown): string {
  return encodeBase64Url(new TextEncoder().encode(canonicalizeJson(value)));
}

/**
 * The JSON value of a token of at most `maximumLength` characters, still to be
 * parsed with the cursor's schema. Throws unless `token` is exactly what
 * `encodeCanonicalCursor` writes for it.
 */
export function decodeCanonicalCursor(token: string, maximumLength: number): unknown {
  if (token.length === 0 || token.length > maximumLength) {
    throw new TypeError('Cursor length is out of range');
  }
  const bytes = decodeCanonicalBase64Url(token);
  if (bytes === null) throw new TypeError('Cursor is not canonical Base64URL');
  // A byte order mark is kept, so the comparison below refuses it.
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  const value = JSON.parse(text) as unknown;
  if (canonicalizeJson(value) !== text) throw new TypeError('Cursor is not canonical JSON');
  return value;
}
