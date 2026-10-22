import {
  cardManifestCodec,
  sourceContentHashSchema,
  type CardManifestEnvelopeV1,
  type SourceContentHash,
} from './contracts';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';

/**
 * Returns the RFC 8785 JCS representation of the normalized current envelope.
 * Schema version is part of the hash input; no self-referential hash field is
 * embedded in CardManifest data.
 */
export function canonicalizeCardManifest(manifestInput: unknown): string {
  const normalizedEnvelope: CardManifestEnvelopeV1 = cardManifestCodec.encode(
    cardManifestCodec.decode(manifestInput).data,
  );
  const canonical = canonicalizeJson(normalizedEnvelope);
  if (canonical === undefined) {
    throw new TypeError('CardManifest cannot be represented as JCS JSON');
  }
  return canonical;
}

/** Computes the immutable CardManifest identity used by resolver snapshots. */
export async function computeCardManifestHash(
  manifestInput: unknown,
): Promise<SourceContentHash> {
  const canonical = canonicalizeCardManifest(manifestInput);
  const bytes = new TextEncoder().encode(canonical);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), (byte) => (
    byte.toString(16).padStart(2, '0')
  )).join('');
  return sourceContentHashSchema.parse(`sha256:${hex}`);
}
