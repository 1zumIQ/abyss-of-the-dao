import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { z } from 'zod';

const CURSOR_MAX_CHARS = 1_024;
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/u;

export function decodeCanonicalCursor<Cursor>(
  value: string,
  schema: z.ZodType<Cursor>,
): Cursor {
  if (
    value.length === 0
    || value.length > CURSOR_MAX_CHARS
    || !BASE64URL_PATTERN.test(value)
  ) {
    throw new TypeError('Invalid cursor');
  }
  const bytes = Buffer.from(value, 'base64url');
  if (bytes.toString('base64url') !== value) {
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
  return Buffer.from(requireCanonicalJson(parsed), 'utf8').toString('base64url');
}
