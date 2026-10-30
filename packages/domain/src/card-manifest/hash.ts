import { digestSha256Hex } from '@daoyuan/crypto/sha256';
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
  return sourceContentHashSchema.parse(`sha256:${await digestSha256Hex(bytes)}`);
}
