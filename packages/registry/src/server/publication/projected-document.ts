import 'server-only';

import { createHash } from 'node:crypto';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { ReleaseDocumentPersistedWire } from '@daoyuan/domain/registry/release-document';
import type { VerifiedRegistryCanonicalWireBytes } from '@daoyuan/domain/registry/snapshot';

/** Owns one schema-validated projector result for this publication invocation. */
export function encodeProjectedReleaseDocument(
  wire: ReleaseDocumentPersistedWire,
): VerifiedRegistryCanonicalWireBytes<ReleaseDocumentPersistedWire> {
  const bytes = Buffer.from(requireCanonicalJson(wire));
  return Object.freeze({
    wire,
    identity: Object.freeze({
      sha256: createHash('sha256').update(bytes).digest('hex'),
      byteLength: bytes.byteLength,
      get canonicalJson() { return bytes.toString('utf8'); },
      get bytes() { return Uint8Array.from(bytes); },
    }),
  });
}
