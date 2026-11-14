import { decodeCanonicalBase64Url, encodeBase64Url } from '@daoyuan/schema/base64';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { z } from 'zod';

const CURSOR_MAX_CHARS = 1_024;
const utf8Encoder = new TextEncoder();

export function decodeCanonicalCursor<Cursor>(
  value: string,
  schema: z.ZodType<Cursor>,
): Cursor {
  if (value.length === 0 || value.length > CURSOR_MAX_CHARS) {
    throw new TypeError('Invalid cursor');
  }
  const bytes = decodeCanonicalBase64Url(value);
  if (bytes === null) {
    throw new TypeError('Non-canonical cursor');
  }
  const json = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const decoded = schema.parse(JSON.parse(json));
  if (requireCanonicalJson(decoded) !== json) {
    throw new TypeError('Non-canonical cursor payload');
  }
  return decoded;
}

export function encodeCanonicalCursor<Cursor>(
  value: Cursor,
  schema: z.ZodType<Cursor>,
): string {
  const parsed = schema.parse(value);
  return encodeBase64Url(utf8Encoder.encode(requireCanonicalJson(parsed)));
}
