import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

/** SHA-256 of canonical JSON: the identity hash of persisted Workshop envelopes. */
export function canonicalJsonSha256(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}
