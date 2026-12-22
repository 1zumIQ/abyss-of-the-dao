import 'server-only';

import { createHash } from 'node:crypto';

/**
 * A revision ID derived from the operation that writes it, so a retry finds
 * the revision an earlier attempt committed. `name` is unique to that write.
 */
export function derivedRevisionId(name: string): string {
  const bytes = createHash('sha256').update(name).digest().subarray(0, 16);
  // A version 8 (custom) UUID of the RFC 9562 variant.
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The stable revision ID for an entry's result in a generation run. */
export function wikiGenerationOperationId(runId: string, entryId: string): string {
  return derivedRevisionId(`wiki-generation:${runId}:${entryId}`);
}
