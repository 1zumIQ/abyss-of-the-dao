import 'server-only';

import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { sql, type SQL } from 'drizzle-orm';
import * as z from 'zod';

import {
  MAX_SUBMISSION_REVIEW_QUEUE_SUMMARY_BYTES,
  submissionContentCodec,
  submissionReviewQueueSummaryCodec,
  type StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';
import { decodePinnedValidationSnapshot } from '@daoyuan/domain/submission/materialize';
import { hasLegacyEntryContentMarkers } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  validationSnapshotCodec,
  validationSnapshotDataSchemaV1Base,
  type StoredValidationSnapshotData,
} from '@daoyuan/domain/submission/validation-snapshot';
import {
  validationExecutionReportCodec,
  completedValidationExecutionReportSchemaV1,
  failedValidationExecutionReportSchemaV1,
  validationGateOf,
  type ValidationExecutionReportDataV1,
  type ValidationSnapshotRelationalLineage,
} from '@daoyuan/validation/domain';
import { canonicalJsonIdentity, canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import { workshopValidationSnapshots } from '@daoyuan/database/workshop/schema';

import { deepFreeze } from '@daoyuan/schema/deep-freeze';

export class ValidationCanonicalError extends Error {
  readonly _tag = 'ValidationCanonicalError';

  constructor(readonly code:
    | 'CATALOG_HASH_MISMATCH'
    | 'SNAPSHOT_PAYLOAD_BYTES_MISMATCH'
    | 'SNAPSHOT_LINEAGE_MISMATCH'
    | 'REPORT_HASH_MISMATCH'
    | 'SNAPSHOT_HASH_MISMATCH', options?: ErrorOptions) {
    super(code === 'CATALOG_HASH_MISMATCH'
      ? 'Validation snapshot does not match its trusted catalog hash'
      : code === 'SNAPSHOT_PAYLOAD_BYTES_MISMATCH'
        ? 'Validation snapshot byte length does not match its canonical content'
        : code === 'SNAPSHOT_LINEAGE_MISMATCH'
          ? 'Validation snapshot does not match its relational lineage'
        : code === 'REPORT_HASH_MISMATCH'
          ? 'Validation report hash does not match its canonical content'
          : 'Validation snapshot hash does not match its canonical content', options);
    this.name = 'ValidationCanonicalError';
  }
}

type EncodedValidationSnapshot = Readonly<{
  envelope: z.output<typeof validationSnapshotCodec.currentSchema>;
  canonicalJson: string;
  snapshotHash: string;
  payloadBytes: number;
}>;

function assertValidationSnapshotCatalogIdentity(
  envelope: EncodedValidationSnapshot['envelope'],
): void {
  const catalogHash = canonicalJsonSha256(envelope.data.trustedCatalog);
  if (catalogHash !== envelope.data.catalogHash) {
    throw new ValidationCanonicalError('CATALOG_HASH_MISMATCH');
  }
}

export function encodeValidationSnapshot(
  snapshot: StoredValidationSnapshotData,
): EncodedValidationSnapshot {
  const envelope = validationSnapshotCodec.encode(snapshot);
  assertValidationSnapshotCatalogIdentity(envelope);
  const encoded = canonicalJsonIdentity(envelope);
  return {
    envelope,
    canonicalJson: encoded.canonicalJson,
    snapshotHash: encoded.sha256,
    payloadBytes: encoded.payloadBytes,
  };
}

export function decodeValidationSnapshot(
  persisted: unknown,
  expected: Pick<EncodedValidationSnapshot, 'snapshotHash' | 'payloadBytes'>,
  pinForRuleExecution = false,
): EncodedValidationSnapshot {
  // The database hash identifies the historical wire envelope, not the
  // codec's normalized current-version projection. Check it before parsing,
  // field stripping, or a future migration can change the verified bytes.
  // A marked frozen snapshot keeps its original identity, which only its
  // reconstruction can match; readers that need its bodies fetch them through
  // its resource references.
  const persistedIdentity = canonicalJsonIdentity(persisted);
  const marked = hasLegacyEntryContentMarkers(persisted);
  if (!marked && persistedIdentity.sha256 !== expected.snapshotHash) {
    throw new ValidationCanonicalError('SNAPSHOT_HASH_MISMATCH');
  }
  const payloadBytes = marked ? expected.payloadBytes : persistedIdentity.payloadBytes;
  if (payloadBytes !== expected.payloadBytes) {
    throw new ValidationCanonicalError('SNAPSHOT_PAYLOAD_BYTES_MISMATCH');
  }
  const envelope = pinForRuleExecution ? decodePinnedValidationSnapshot(persisted) : validationSnapshotCodec.decode(persisted);
  // Matching bytes are the ones the encoder wrote after checking the catalog
  // hash. Only a marked snapshot, whose bytes are unverified, checks it here.
  if (marked) assertValidationSnapshotCatalogIdentity(envelope);
  return {
    envelope,
    canonicalJson: persistedIdentity.canonicalJson,
    snapshotHash: marked ? expected.snapshotHash : persistedIdentity.sha256,
    payloadBytes,
  };
}

export function decodeValidationSnapshotWithLineage(
  persisted: unknown,
  expected: ValidationSnapshotRelationalLineage & Pick<EncodedValidationSnapshot, 'snapshotHash' | 'payloadBytes'>,
  pinForRuleExecution = false,
): EncodedValidationSnapshot {
  const decoded = decodeValidationSnapshot(persisted, expected, pinForRuleExecution);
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
type ValidationSnapshotIdentityRowKey =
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

type ValidationSnapshotIdentitySelection = Readonly<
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

/** The snapshot row's own identity columns, which its envelope must repeat. */
export const validationSnapshotLineageSelection = Object.freeze({
  snapshotHash: workshopValidationSnapshots.snapshotHash,
  packageRecordId: workshopValidationSnapshots.packageRecordId,
  workItemId: workshopValidationSnapshots.workItemId,
  draftId: workshopValidationSnapshots.draftId,
  revision: workshopValidationSnapshots.revision,
  sourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
});

/**
 * Decodes the projected identity and keeps the invariant
 * `decodeValidationSnapshotWithLineage` enforces while it holds the whole
 * envelope: the envelope's identity copies equal their own row.
 */
export function decodeValidationSnapshotIdentity(
  row: ValidationSnapshotIdentityRow,
  lineage: ValidationSnapshotRelationalLineage,
): ValidationSnapshotIdentity {
  const parsed = validationSnapshotIdentitySchema.safeParse(Object.fromEntries(
    validationSnapshotIdentityFields.map(({ key, rowKey }) => [key, row[rowKey]]),
  ));
  if (!parsed.success) {
    throw new ValidationCanonicalError('SNAPSHOT_LINEAGE_MISMATCH', { cause: parsed.error });
  }
  assertValidationSnapshotIdentityMatchesRow(parsed.data, lineage);
  return parsed.data;
}

function assertValidationSnapshotIdentityMatchesRow(
  identity: ValidationSnapshotRelationalLineage,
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
  if (summary.gate !== validationGateOf(summary.errorCount)) {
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

export function encodeValidationExecutionReport(
  report: ValidationExecutionReportDataV1,
) {
  const envelope = deepFreeze(validationExecutionReportCodec.encode(report));
  const encoded = canonicalJsonIdentity(envelope);
  return Object.freeze({
    envelope,
    canonicalJson: encoded.canonicalJson,
    reportHash: encoded.sha256,
  });
}

/**
 * Verifies the persisted report bytes once; the parsed envelope is not hashed
 * again. `payloadBytes` is the length of the verified canonical bytes.
 */
export function decodeValidationExecutionReport(
  persisted: unknown,
  expectedReportHash: string,
) {
  const { sha256: reportHash, payloadBytes } = canonicalJsonIdentity(persisted);
  if (reportHash !== expectedReportHash) {
    throw new ValidationCanonicalError('REPORT_HASH_MISMATCH');
  }
  return Object.freeze({
    envelope: deepFreeze(validationExecutionReportCodec.decode(persisted)),
    reportHash,
    payloadBytes,
  });
}

export function encodeSubmissionContent(content: StoredSubmissionContentData) {
  const envelope = deepFreeze(submissionContentCodec.encode(content));
  const encoded = canonicalJsonIdentity(envelope);
  return Object.freeze({
    envelope,
    canonicalJson: encoded.canonicalJson,
    contentHash: encoded.sha256,
    payloadBytes: encoded.payloadBytes,
  });
}

export function encodeSubmissionReviewQueueSummary(
  content: StoredSubmissionContentData,
) {
  const envelope = deepFreeze(submissionReviewQueueSummaryCodec.encode({
    packageId: content.package.id,
    packageType: content.package.type,
    version: content.package.version,
    displayName: content.package.displayName,
  }));
  const canonicalJson = canonicalizeJson(envelope);
  const payloadBytes = Buffer.byteLength(canonicalJson, 'utf8');
  if (payloadBytes > MAX_SUBMISSION_REVIEW_QUEUE_SUMMARY_BYTES) {
    throw new TypeError('Submission review queue summary exceeds its byte limit');
  }
  return Object.freeze({ envelope, canonicalJson, payloadBytes });
}
