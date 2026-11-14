import 'server-only';

import { createHash } from 'node:crypto';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import type { ReleaseDocumentPersistedWire } from '@daoyuan/domain/registry/release-document';
import type { VerifiedRegistryCanonicalWireBytes } from '@daoyuan/domain/registry/snapshot';

declare const projectedReleaseDocumentBrand: unique symbol;

/**
 * One ReleaseDocument the projector produced in this invocation: its deeply
 * frozen strict wire and the canonical bytes and identity encoded from it.
 * Only {@link encodeProjectedReleaseDocument} constructs it, so its bytes and
 * wire cannot diverge and consumers need not parse, encode or hash it again.
 */
export type ProjectedReleaseDocument = VerifiedRegistryCanonicalWireBytes<ReleaseDocumentPersistedWire>
  & Readonly<{ [projectedReleaseDocumentBrand]: true }>;

const projectedReleaseDocuments = new WeakSet<object>();

function deepFreeze(value: unknown): void {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
}

/**
 * Seals the projector's schema-validated wire. The wire is frozen so the Index
 * binding check on the upload side reads the exact document the bytes encode.
 */
export function encodeProjectedReleaseDocument(
  wire: ReleaseDocumentPersistedWire,
): ProjectedReleaseDocument {
  const bytes = Buffer.from(requireCanonicalJson(wire));
  deepFreeze(wire);
  const projected = Object.freeze({
    wire,
    identity: Object.freeze({
      sha256: createHash('sha256').update(bytes).digest('hex'),
      byteLength: bytes.byteLength,
      get canonicalJson() { return bytes.toString('utf8'); },
      get bytes() { return Uint8Array.from(bytes); },
    }),
  }) as ProjectedReleaseDocument;
  projectedReleaseDocuments.add(projected);
  return projected;
}

/** Whether a value is exactly a result of {@link encodeProjectedReleaseDocument}, not a copy of one. */
export function isProjectedReleaseDocument(value: unknown): value is ProjectedReleaseDocument {
  return typeof value === 'object' && value !== null && projectedReleaseDocuments.has(value);
}
