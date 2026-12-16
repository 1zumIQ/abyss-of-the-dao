import { digestSha256Hex } from '@daoyuan/crypto/sha256';
import {
  sourceContentHashSchema,
  type SourceContentHash,
} from './contracts';
import {
  decodePersistedCardManifest,
  type PersistedCardManifestEnvelope,
} from './single-core';
import { canonicalizeParsedJson } from '@daoyuan/schema/canonical-json';

const UTF8_ENCODER = new TextEncoder();

/**
 * Returns the RFC 8785 JCS representation of the envelope as published. The
 * schema version is part of the hash input, and a manifest is hashed in the
 * version it was published in, never in its normalized single-core form; no
 * self-referential hash field is embedded in CardManifest data.
 */
export function canonicalizeCardManifest(manifestInput: unknown): string {
  return canonicalizeParsedJson(decodePersistedCardManifest(manifestInput));
}

/** Computes the immutable CardManifest identity for an already-decoded envelope. */
export async function computeDecodedCardManifestHash(
  envelope: PersistedCardManifestEnvelope,
): Promise<SourceContentHash> {
  const canonical = canonicalizeParsedJson(envelope);
  const bytes = UTF8_ENCODER.encode(canonical);
  return sourceContentHashSchema.parse(`sha256:${await digestSha256Hex(bytes)}`);
}

/** Computes the immutable CardManifest identity used by resolver snapshots. */
export async function computeCardManifestHash(
  manifestInput: unknown,
): Promise<SourceContentHash> {
  return computeDecodedCardManifestHash(decodePersistedCardManifest(manifestInput));
}
