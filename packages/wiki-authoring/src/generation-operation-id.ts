import 'server-only';

import { createHash } from 'node:crypto';

/** The stable revision ID for an entry's result in a generation run. */
export function wikiGenerationOperationId(runId: string, entryId: string): string {
  const bytes = createHash('sha256').update(`wiki-generation:${runId}:${entryId}`).digest().subarray(0, 16);
  // A version 8 (custom) UUID of the RFC 9562 variant.
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
