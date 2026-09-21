import 'server-only';

import { createHash, timingSafeEqual } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';

import {
  MAX_SUBMISSION_REVIEW_QUEUE_SUMMARY_BYTES,
  ValidationSnapshotSchemaVersion,
  validationSnapshotCodec,
  validationSnapshotDataSchemaV1Base,
  submissionContentCodec,
  submissionReviewQueueSummaryCodec,
  validationExecutionReportCodec,
  validationSnapshotEnvelopeSchemaV2,
  type SubmissionContentDataV2,
  type ValidationExecutionReportDataV1,
  type ValidationSnapshotDataV2,
} from '@/modules/validation/domain';
import { workshopValidationSnapshots } from '@/platform/database/schema/validation';

import { cloneAndDeepFreeze } from './deep-freeze';

export class ValidationCanonicalError extends Error {
  constructor(readonly code:
    | 'CATALOG_HASH_MISMATCH'
    | 'SNAPSHOT_PAYLOAD_BYTES_MISMATCH'
    | 'SNAPSHOT_LINEAGE_MISMATCH'
    | 'REPORT_HASH_MISMATCH'
    | 'SNAPSHOT_HASH_MISMATCH') {
    super(code === 'CATALOG_HASH_MISMATCH'
      ? 'Validation snapshot does not match its trusted catalog hash'
      : code === 'SNAPSHOT_PAYLOAD_BYTES_MISMATCH'
        ? 'Validation snapshot byte length does not match its canonical content'
        : code === 'SNAPSHOT_LINEAGE_MISMATCH'
          ? 'Validation snapshot does not match its relational lineage'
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
  envelope: typeof validationSnapshotEnvelopeSchemaV2['_output'];
  canonicalJson: string;
  snapshotHash: string;
  payloadBytes: number;
}>;

function assertValidationSnapshotCatalogIdentity(
  envelope: typeof validationSnapshotEnvelopeSchemaV2['_output'],
): void {
  const catalogHash = sha256CanonicalJson(envelope.data.trustedCatalog).sha256;
  if (!equalHash(catalogHash, envelope.data.catalogHash)) {
    throw new ValidationCanonicalError('CATALOG_HASH_MISMATCH');
  }
}

export function encodeValidationSnapshot(
  snapshot: ValidationSnapshotDataV2,
): EncodedValidationSnapshot {
  const envelope = validationSnapshotEnvelopeSchemaV2.parse({
    schemaVersion: ValidationSnapshotSchemaVersion,
    data: snapshot,
  });
  assertValidationSnapshotCatalogIdentity(envelope);
  const encoded = sha256CanonicalJson(envelope);
  return {
    envelope,
    canonicalJson: encoded.canonicalJson,
    snapshotHash: encoded.sha256,
    payloadBytes: Buffer.byteLength(encoded.canonicalJson, 'utf8'),
  };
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
  const payloadBytes = Buffer.byteLength(persistedIdentity.canonicalJson, 'utf8');
  if (payloadBytes !== expected.payloadBytes) {
    throw new ValidationCanonicalError('SNAPSHOT_PAYLOAD_BYTES_MISMATCH');
  }
  const envelope = validationSnapshotCodec.decode(persisted);
  assertValidationSnapshotCatalogIdentity(envelope);
  return {
    envelope,
    canonicalJson: persistedIdentity.canonicalJson,
    snapshotHash: persistedIdentity.sha256,
    payloadBytes,
  };
}

export function decodeValidationSnapshotWithLineage(
  persisted: unknown,
  expected: Readonly<{
    snapshotHash: string;
    payloadBytes: number;
    packageRecordId: string;
    workItemId: string;
    draftId: string;
    revision: number;
    sourceDraftHash: string;
  }>,
): EncodedValidationSnapshot {
  const decoded = decodeValidationSnapshot(persisted, expected);
  const snapshot = decoded.envelope.data;
  if (
    snapshot.packageRecordId !== expected.packageRecordId
    || snapshot.workItemId !== expected.workItemId
    || snapshot.draftId !== expected.draftId
    || snapshot.revision !== expected.revision
    || snapshot.sourceDraftHash !== expected.sourceDraftHash
  ) {
    throw new ValidationCanonicalError('SNAPSHOT_LINEAGE_MISMATCH');
  }
  return decoded;
}

/**
 * The snapshot identities that validation and review compare against relational
 * lineage, read without transferring the full snapshot envelope.
 *
 * These fields live at the top level of `data` in both envelope versions, so one
 * JSON path serves every persisted row. Use this wherever a caller asserts
 * snapshot lineage but never consumes the sealed draft, asset sources, or
 * trusted catalog.
 */
export const validationSnapshotCoreSchema = z.strictObject({
  baseRelease: validationSnapshotDataSchemaV1Base.shape.baseRelease,
  catalogHash: validationSnapshotDataSchemaV1Base.shape.catalogHash,
  packageId: validationSnapshotDataSchemaV1Base.shape.packageId,
  packageType: validationSnapshotDataSchemaV1Base.shape.packageType,
});

export type ValidationSnapshotCore = z.infer<typeof validationSnapshotCoreSchema>;

export type ValidationSnapshotCoreSelection = Readonly<{
  snapshotBaseRelease: SQL<unknown>;
  snapshotCatalogHash: SQL<unknown>;
  snapshotPackageId: SQL<unknown>;
  snapshotPackageType: SQL<unknown>;
}>;

export const validationSnapshotCoreSelection: ValidationSnapshotCoreSelection = {
  snapshotBaseRelease: sql<unknown>`${workshopValidationSnapshots.contentEnvelope}
    #> '{data,baseRelease}'`,
  snapshotCatalogHash: sql<unknown>`${workshopValidationSnapshots.contentEnvelope}
    #>> '{data,catalogHash}'`,
  snapshotPackageId: sql<unknown>`${workshopValidationSnapshots.contentEnvelope}
    #>> '{data,packageId}'`,
  snapshotPackageType: sql<unknown>`${workshopValidationSnapshots.contentEnvelope}
    #>> '{data,packageType}'`,
};

export function decodeValidationSnapshotCore(
  selection: Readonly<{
    snapshotBaseRelease: unknown;
    snapshotCatalogHash: unknown;
    snapshotPackageId: unknown;
    snapshotPackageType: unknown;
  }>,
): ValidationSnapshotCore {
  const parsed = validationSnapshotCoreSchema.safeParse({
    baseRelease: selection.snapshotBaseRelease,
    catalogHash: selection.snapshotCatalogHash,
    packageId: selection.snapshotPackageId,
    packageType: selection.snapshotPackageType,
  });
  if (!parsed.success) {
    throw new ValidationCanonicalError('SNAPSHOT_LINEAGE_MISMATCH');
  }
  return parsed.data;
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

export function encodeSubmissionContent(content: SubmissionContentDataV2) {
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
  content: SubmissionContentDataV2,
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
