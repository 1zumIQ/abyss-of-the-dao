import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import {
  cardManifestCodec,
  sourceContentHashSchema,
  type CardManifestEnvelopeV1,
  type SourceContentHash,
} from './contracts';
import { canonicalizeParsedJson } from '@daoyuan/schema/canonical-json';

const UTF8_ENCODER = new TextEncoder();

/**
 * Returns the RFC 8785 JCS representation of the normalized current envelope.
 * Schema version is part of the hash input; no self-referential hash field is
 * embedded in CardManifest data.
 */
export function canonicalizeCardManifest(manifestInput: unknown): string {
  const normalizedEnvelope: CardManifestEnvelopeV1 = cardManifestCodec.decode(manifestInput);
  return canonicalizeParsedJson(normalizedEnvelope);
}

/** Computes the immutable CardManifest identity for an already-decoded envelope. */
export async function computeDecodedCardManifestHash(
  envelope: CardManifestEnvelopeV1,
): Promise<SourceContentHash> {
  const canonical = canonicalizeParsedJson(envelope);
  const bytes = UTF8_ENCODER.encode(canonical);
  return sourceContentHashSchema.parse(`sha256:${await digestSha256Hex(bytes)}`);
}

/** Computes the immutable CardManifest identity used by resolver snapshots. */
export async function computeCardManifestHash(
  manifestInput: unknown,
): Promise<SourceContentHash> {
  return computeDecodedCardManifestHash(cardManifestCodec.decode(manifestInput));
}
