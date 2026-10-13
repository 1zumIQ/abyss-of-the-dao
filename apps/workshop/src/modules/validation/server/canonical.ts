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
  completedValidationExecutionReportSchemaV1,
  failedValidationExecutionReportSchemaV1,
  validationSnapshotEnvelopeSchemaV2,
  type SubmissionContentDataV2,
  type ValidationExecutionReportDataV1,
  type ValidationSnapshotDataV2,
} from '@/modules/validation/domain';
import { workshopValidationSnapshots } from '@/platform/database/schema/validation';

import { cloneAndDeepFreeze, deepFreeze } from './deep-freeze';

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
  assertValidationSnapshotIdentityMatchesRow(decoded.envelope.data, expected);
  return decoded;
}

/**
 * The snapshot identities that validation, review and authoring compare against
 * relational lineage, read without transferring the full snapshot envelope.
 *
 * These fields sit at the top level of `data` in both envelope versions, so the
 * key is the JSON path leaf for every persisted row. The projection is derived
 * from the envelope body schema, so the schema, the SQL paths and the decoder
 * cannot drift apart.
 */
const validationSnapshotIdentitySchema = validationSnapshotDataSchemaV1Base.pick({
  packageRecordId: true,
  packageId: true,
  packageType: true,
  workItemId: true,
  draftId: true,
  revision: true,
  sourceDraftHash: true,
  baseRelease: true,
  catalogHash: true,
});

export type ValidationSnapshotIdentity = z.infer<typeof validationSnapshotIdentitySchema>;

/**
 * Selected keys are prefixed so one query can project the identity alongside the
 * snapshot row's own relational columns without a name collision: `envelope*`
 * names the copy inside the envelope, `snapshot*` names the row column.
 */
export type ValidationSnapshotIdentityRowKey =
  `envelope${Capitalize<keyof ValidationSnapshotIdentity & string>}`;

type ValidationSnapshotIdentityField = Readonly<{
  key: keyof ValidationSnapshotIdentity;
  rowKey: ValidationSnapshotIdentityRowKey;
}>;

const validationSnapshotIdentityFields: readonly ValidationSnapshotIdentityField[] = (
  Object.keys(validationSnapshotIdentitySchema.shape) as Array<
    keyof ValidationSnapshotIdentity
  >
).map((key) => ({
  key,
  rowKey: identityRowKey(key),
}));

function identityRowKey(
  key: keyof ValidationSnapshotIdentity,
): ValidationSnapshotIdentityRowKey {
  const capitalized = `${key.charAt(0).toUpperCase()}${key.slice(1)}`;
  return `envelope${capitalized}` as ValidationSnapshotIdentityRowKey;
}

export type ValidationSnapshotIdentitySelection = Readonly<
  Record<ValidationSnapshotIdentityRowKey, SQL<unknown>>
>;

/** A query result that projected the identity alongside whatever else it needed. */
export type ValidationSnapshotIdentityRow = Readonly<
  Record<ValidationSnapshotIdentityRowKey, unknown>
>;

export const validationSnapshotIdentitySelection: ValidationSnapshotIdentitySelection = (
  Object.freeze(Object.fromEntries(
    validationSnapshotIdentityFields.map(({ key, rowKey }) => [
      rowKey,
      // `#>` keeps JSON types: `revision` arrives as a number, which `#>>` would
      // stringify and the schema would then reject.
      sql<unknown>`${workshopValidationSnapshots.contentEnvelope} #> ${sql.raw(
        `'{data,${key}}'`,
      )}`,
    ]),
  )) as ValidationSnapshotIdentitySelection
);

export function decodeValidationSnapshotIdentity(
  row: ValidationSnapshotIdentityRow,
): ValidationSnapshotIdentity {
  const parsed = validationSnapshotIdentitySchema.safeParse(Object.fromEntries(
    validationSnapshotIdentityFields.map(({ key, rowKey }) => [key, row[rowKey]]),
  ));
  if (!parsed.success) {
    throw new ValidationCanonicalError('SNAPSHOT_LINEAGE_MISMATCH');
  }
  return parsed.data;
}

/** The snapshot row's own lineage columns, of which the envelope carries a copy. */
export type ValidationSnapshotRelationalLineage = Readonly<{
  packageRecordId: string;
  workItemId: string;
  draftId: string;
  revision: number;
  sourceDraftHash: string;
}>;

/**
 * Keeps the invariant `decodeValidationSnapshotWithLineage` enforced while it
 * held the whole envelope: the envelope's identity copies equal their own row.
 * Callers that project the identity run this instead of relying on the body.
 */
export function assertValidationSnapshotIdentityMatchesRow(
  identity: ValidationSnapshotIdentity,
  lineage: ValidationSnapshotRelationalLineage,
): void {
  if (
    identity.packageRecordId !== lineage.packageRecordId
    || identity.workItemId !== lineage.workItemId
    || identity.draftId !== lineage.draftId
    || identity.revision !== lineage.revision
    || identity.sourceDraftHash !== lineage.sourceDraftHash
  ) {
    throw new ValidationCanonicalError('SNAPSHOT_LINEAGE_MISMATCH');
  }
}

const completedValidationReportMetadataSchemaV1 = z.object(
  completedValidationExecutionReportSchemaV1.shape,
).omit({ findings: true }).superRefine(({ summary }, context) => {
  if (summary.gate !== (summary.errorCount === 0 ? 'passed' : 'blocked')) {
    context.addIssue({
      code: 'custom',
      path: ['summary', 'gate'],
      message: 'Validation gate must match its error count',
    });
  }
});

const validationReportMetadataEnvelopeSchemaV1 = z.object({
  schemaVersion: z.literal(1),
  data: z.discriminatedUnion('status', [
    completedValidationReportMetadataSchemaV1,
    failedValidationExecutionReportSchemaV1,
  ]),
});

export type ValidationExecutionReportMetadata = z.infer<
  typeof validationReportMetadataEnvelopeSchemaV1
>['data'];

const validationReportMetadataFields = [...new Set([
  ...Object.keys(completedValidationReportMetadataSchemaV1.shape),
  ...Object.keys(failedValidationExecutionReportSchemaV1.shape),
])];

/** UI status reads trust immutable terminal writers, without transferring findings. */
export function validationExecutionReportMetadataProjection(envelope: SQL): SQL<unknown> {
  const fields = sql.join(validationReportMetadataFields.map((key) => (
    sql`${sql.identifier(key)} jsonb`
  )), sql`, `);
  return sql<unknown>`case when ${envelope} is null then null else jsonb_build_object(
    'schemaVersion', ${envelope} -> 'schemaVersion',
    'data', (select to_jsonb(report_metadata) from jsonb_to_record(${envelope} -> 'data')
      as report_metadata(${fields}))
  ) end`;
}

/** This projection does not claim a complete report hash or finding validation. */
export function decodeValidationExecutionReportMetadata(persisted: unknown): ValidationExecutionReportMetadata {
  return validationReportMetadataEnvelopeSchemaV1.parse(persisted).data;
}

function finishOwnedReportEnvelope(
  parsed: Readonly<{ schemaVersion: 1; data: ValidationExecutionReportDataV1 }>,
) {
  const envelope = deepFreeze(parsed);
  const encoded = sha256CanonicalJson(envelope);
  return Object.freeze({
    envelope,
    canonicalJson: encoded.canonicalJson,
    reportHash: encoded.sha256,
  });
}

export function encodeValidationExecutionReport(
  report: ValidationExecutionReportDataV1,
) {
  return finishOwnedReportEnvelope(validationExecutionReportCodec.encode(report));
}

export function decodeValidationExecutionReport(
  persisted: unknown,
  expectedReportHash: string,
) {
  const persistedIdentity = sha256CanonicalJson(persisted);
  if (!equalHash(persistedIdentity.sha256, expectedReportHash)) {
    throw new ValidationCanonicalError('REPORT_HASH_MISMATCH');
  }
  // The shipped report lineage is V1 with an identity migration. Its persisted
  // schema already owns and validates the complete tree. A future report
  // version or migration must update this current-envelope path explicitly.
  return finishOwnedReportEnvelope(validationExecutionReportCodec.persistedSchema.parse(persisted));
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
