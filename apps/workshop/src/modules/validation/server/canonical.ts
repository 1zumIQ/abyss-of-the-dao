import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import {
  submissionContentCodec,
  validationExecutionReportCodec,
  validationRulesetManifestCodec,
  validationRulesetDescriptorSchemaV1,
  validationSnapshotCodec,
  type SubmissionContentDataV1,
  type ValidationExecutionReportDataV1,
  type ValidationRulesetDescriptorV1,
  type ValidationRulesetManifestDataV1,
  type ValidationSnapshotDataV1,
} from '@/modules/validation/domain';

import { cloneAndDeepFreeze } from './deep-freeze';

export class ValidationCanonicalError extends Error {
  constructor(readonly code:
    | 'SOURCE_DRAFT_HASH_MISMATCH'
    | 'CATALOG_HASH_MISMATCH'
    | 'SNAPSHOT_HASH_MISMATCH') {
    super(code === 'SOURCE_DRAFT_HASH_MISMATCH'
      ? 'Validation snapshot does not match its source Draft hash'
      : code === 'CATALOG_HASH_MISMATCH'
        ? 'Validation snapshot does not match its trusted catalog hash'
        : 'Validation snapshot hash does not match its canonical content');
    this.name = 'ValidationCanonicalError';
  }
}

export function sha256CanonicalJson(value: unknown): Readonly<{
  canonicalJson: string;
  sha256: string;
}> {
  const canonicalJson = requireCanonicalJson(value);
  return Object.freeze({
    canonicalJson,
    sha256: createHash('sha256').update(canonicalJson, 'utf8').digest('hex'),
  });
}

function equalHash(actual: string, expected: string): boolean {
  const actualBytes = Buffer.from(actual, 'hex');
  const expectedBytes = Buffer.from(expected, 'hex');
  return actualBytes.byteLength === expectedBytes.byteLength
    && timingSafeEqual(actualBytes, expectedBytes);
}

export type EncodedValidationSnapshot = Readonly<{
  envelope: ReturnType<typeof validationSnapshotCodec.encode>;
  canonicalJson: string;
  snapshotHash: string;
}>;

export function encodeValidationSnapshot(
  snapshot: ValidationSnapshotDataV1,
): EncodedValidationSnapshot {
  const envelope = cloneAndDeepFreeze(validationSnapshotCodec.encode(snapshot));
  const draftHash = sha256CanonicalJson(envelope.data.draft).sha256;
  if (!equalHash(draftHash, envelope.data.sourceDraftHash)) {
    throw new ValidationCanonicalError('SOURCE_DRAFT_HASH_MISMATCH');
  }
  const catalogHash = sha256CanonicalJson(envelope.data.trustedCatalog).sha256;
  if (!equalHash(catalogHash, envelope.data.catalogHash)) {
    throw new ValidationCanonicalError('CATALOG_HASH_MISMATCH');
  }
  const encoded = sha256CanonicalJson(envelope);
  return Object.freeze({
    envelope,
    canonicalJson: encoded.canonicalJson,
    snapshotHash: encoded.sha256,
  });
}

export function decodeValidationSnapshot(
  persisted: unknown,
  expectedSnapshotHash: string,
): EncodedValidationSnapshot {
  // The database hash identifies the historical wire envelope, not the
  // codec's normalized current-version projection. Check it before parsing,
  // field stripping, or a future migration can change the verified bytes.
  const persistedIdentity = sha256CanonicalJson(persisted);
  if (!equalHash(persistedIdentity.sha256, expectedSnapshotHash)) {
    throw new ValidationCanonicalError('SNAPSHOT_HASH_MISMATCH');
  }
  const decoded = validationSnapshotCodec.decode(persisted);
  return encodeValidationSnapshot(decoded.data);
}

export function createValidationRulesetDescriptor(
  manifest: ValidationRulesetManifestDataV1,
): ValidationRulesetDescriptorV1 {
  const envelope = cloneAndDeepFreeze(validationRulesetManifestCodec.encode(manifest));
  const manifestHash = sha256CanonicalJson(envelope).sha256;
  return cloneAndDeepFreeze(validationRulesetDescriptorSchemaV1.parse({
    rulesetVersion: envelope.data.rulesetVersion,
    manifestHash,
    rules: envelope.data.rules,
  }));
}

export function encodeValidationExecutionReport(
  report: ValidationExecutionReportDataV1,
) {
  const envelope = cloneAndDeepFreeze(validationExecutionReportCodec.encode(report));
  const encoded = sha256CanonicalJson(envelope);
  return Object.freeze({
    envelope,
    canonicalJson: encoded.canonicalJson,
    reportHash: encoded.sha256,
  });
}

export function encodeSubmissionContent(content: SubmissionContentDataV1) {
  const envelope = cloneAndDeepFreeze(submissionContentCodec.encode(content));
  const encoded = sha256CanonicalJson(envelope);
  return Object.freeze({
    envelope,
    canonicalJson: encoded.canonicalJson,
    contentHash: encoded.sha256,
    payloadBytes: new TextEncoder().encode(encoded.canonicalJson).byteLength,
  });
}
