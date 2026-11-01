import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

function sha256Utf8(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Canonical bytes, hash, and length that persisted Workshop envelopes are verified against. */
export function canonicalJsonIdentity(value: unknown): Readonly<{
  canonicalJson: string;
  sha256: string;
  payloadBytes: number;
}> {
  const canonicalJson = requireCanonicalJson(value);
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

/** Hash/size checks must not retain the full serialized payload in their result. */
export function canonicalJsonDigest(value: unknown): Readonly<{
  sha256: string;
  payloadBytes: number;
}> {
  const canonicalJson = requireCanonicalJson(value);
  return Object.freeze({
    sha256: sha256Utf8(canonicalJson),
    payloadBytes: Buffer.byteLength(canonicalJson, 'utf8'),
  });
}
