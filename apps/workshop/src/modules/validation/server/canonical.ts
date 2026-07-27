import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { z } from 'zod';

import { sha256Schema } from '@/modules/content/domain';
import {
  MAX_SUBMISSION_REVIEW_QUEUE_SUMMARY_BYTES,
  submissionContentCodec,
  submissionReviewQueueSummaryCodec,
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

const validationSnapshotWireCatalogSchema = z.object({
  schemaVersion: z.literal(1),
  data: z.object({
    catalogHash: sha256Schema,
    trustedCatalog: z.unknown(),
  }),
});

export class ValidationCanonicalError extends Error {
  constructor(readonly code:
    | 'CATALOG_HASH_MISMATCH'
    | 'SNAPSHOT_PAYLOAD_BYTES_MISMATCH'
    | 'REPORT_HASH_MISMATCH'
    | 'SNAPSHOT_HASH_MISMATCH') {
    super(code === 'CATALOG_HASH_MISMATCH'
      ? 'Validation snapshot does not match its trusted catalog hash'
      : code === 'SNAPSHOT_PAYLOAD_BYTES_MISMATCH'
        ? 'Validation snapshot byte length does not match its canonical content'
        : code === 'REPORT_HASH_MISMATCH'
          ? 'Validation report hash does not match its canonical content'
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
  payloadBytes: number;
}>;

function encodeNormalizedValidationSnapshot(
  snapshot: ValidationSnapshotDataV1,
): EncodedValidationSnapshot {
  const envelope = cloneAndDeepFreeze(validationSnapshotCodec.encode(snapshot));
  const encoded = sha256CanonicalJson(envelope);
  return Object.freeze({
    envelope,
    canonicalJson: encoded.canonicalJson,
    snapshotHash: encoded.sha256,
    payloadBytes: new TextEncoder().encode(encoded.canonicalJson).byteLength,
  });
}

export function encodeValidationSnapshot(
  snapshot: ValidationSnapshotDataV1,
): EncodedValidationSnapshot {
  const envelope = cloneAndDeepFreeze(validationSnapshotCodec.encode(snapshot));
  const catalogHash = sha256CanonicalJson(envelope.data.trustedCatalog).sha256;
  if (!equalHash(catalogHash, envelope.data.catalogHash)) {
    throw new ValidationCanonicalError('CATALOG_HASH_MISMATCH');
  }
  return encodeNormalizedValidationSnapshot(envelope.data);
}

export function decodeValidationSnapshot(
  persisted: unknown,
  expected: Readonly<{
    snapshotHash: string;
    payloadBytes: number;
  }>,
): EncodedValidationSnapshot {
  // The database hash identifies the historical wire envelope, not the
  // codec's normalized current-version projection. Check it before parsing,
  // field stripping, or a future migration can change the verified bytes.
  const persistedIdentity = sha256CanonicalJson(persisted);
  if (!equalHash(persistedIdentity.sha256, expected.snapshotHash)) {
    throw new ValidationCanonicalError('SNAPSHOT_HASH_MISMATCH');
  }
  if (
    new TextEncoder().encode(persistedIdentity.canonicalJson).byteLength
    !== expected.payloadBytes
  ) {
    throw new ValidationCanonicalError('SNAPSHOT_PAYLOAD_BYTES_MISMATCH');
  }
  const wireCatalog = validationSnapshotWireCatalogSchema.parse(persisted).data;
  const catalogHash = sha256CanonicalJson(wireCatalog.trustedCatalog).sha256;
  if (!equalHash(catalogHash, wireCatalog.catalogHash)) {
    throw new ValidationCanonicalError('CATALOG_HASH_MISMATCH');
  }
  const decoded = validationSnapshotCodec.decode(persisted);
  return encodeNormalizedValidationSnapshot(decoded.data);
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

export function decodeValidationExecutionReport(
  persisted: unknown,
  expectedReportHash: string,
) {
  const persistedIdentity = sha256CanonicalJson(persisted);
  if (!equalHash(persistedIdentity.sha256, expectedReportHash)) {
    throw new ValidationCanonicalError('REPORT_HASH_MISMATCH');
  }
  return encodeValidationExecutionReport(
    validationExecutionReportCodec.decode(persisted).data,
  );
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

export function encodeSubmissionReviewQueueSummary(
  content: SubmissionContentDataV1,
) {
  const envelope = cloneAndDeepFreeze(submissionReviewQueueSummaryCodec.encode({
    packageId: content.package.id,
    packageType: content.package.type,
    version: content.package.version,
    displayName: content.package.displayName,
  }));
  const canonicalJson = requireCanonicalJson(envelope);
  const payloadBytes = new TextEncoder().encode(canonicalJson).byteLength;
  if (payloadBytes > MAX_SUBMISSION_REVIEW_QUEUE_SUMMARY_BYTES) {
    throw new TypeError('Submission review queue summary exceeds its byte limit');
  }
  return Object.freeze({ envelope, canonicalJson, payloadBytes });
}
