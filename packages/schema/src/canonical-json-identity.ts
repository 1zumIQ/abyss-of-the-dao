import 'server-only';

import * as crypto from 'node:crypto';

import { requireCanonicalJson, type CanonicalJsonTexts } from '@daoyuan/schema/canonical-json';

/** Lowercase hex SHA-256 of a text's UTF-8 bytes: the identity of stored bytes kept in their own format. */
export function sha256Utf8(text: string): string {
  return typeof crypto.hash === 'function' ? crypto.hash('sha256', text, 'hex')
    : crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Canonical bytes, hash, and length that persisted Workshop envelopes are
 * verified against. `known` reuses texts of recorded subtrees, as in `canonicalizeJson`.
 */
export function canonicalJsonIdentity(value: unknown, known?: CanonicalJsonTexts): Readonly<{
  canonicalJson: string;
  sha256: string;
  payloadBytes: number;
}> {
  const canonicalJson = requireCanonicalJson(value, known);
  return Object.freeze({
    canonicalJson,
    sha256: sha256Utf8(canonicalJson),
    payloadBytes: Buffer.byteLength(canonicalJson, 'utf8'),
  });
}

/** SHA-256 of canonical JSON: the identity hash of persisted Workshop envelopes. */
export function canonicalJsonSha256(value: unknown): string {
  return sha256Utf8(requireCanonicalJson(value));
}
