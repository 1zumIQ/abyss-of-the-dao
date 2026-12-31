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
  composedValidationSnapshotDataSchema,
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

import type { FrozenWorkshopValidationCatalog } from './catalog';
import type { ActiveValidationRun } from './persistence';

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

type DecodedValidationSnapshot = EncodedValidationSnapshot & Pick<ActiveValidationRun, 'legacySnapshot'>;

function assertValidationSnapshotCatalogIdentity(
  envelope: EncodedValidationSnapshot['envelope'],
): void {
  const catalogHash = canonicalJsonSha256(envelope.data.trustedCatalog);
  if (catalogHash !== envelope.data.catalogHash) {
    throw new ValidationCanonicalError('CATALOG_HASH_MISMATCH');
  }
}

/**
 * The stored snapshot of a materialized Draft and the frozen current catalog.
 * Both were parsed by their owners, so neither is parsed, nor the catalog
 * serialized or hashed, again.
 */
export function encodeValidationSnapshot(
  facts: Omit<StoredValidationSnapshotData, 'catalogHash' | 'trustedCatalog'>,
  catalog: FrozenWorkshopValidationCatalog,
): EncodedValidationSnapshot {
  const envelope = {
    schemaVersion: validationSnapshotCodec.schemaVersion,
    data: composedValidationSnapshotDataSchema.parse({
      ...facts,
      catalogHash: catalog.catalogHash,
      trustedCatalog: catalog.envelope,
    }),
  };
  const encoded = canonicalJsonIdentity(envelope, catalog.texts);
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
): DecodedValidationSnapshot {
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
  // Matching bytes are the ones the encoder wrote with the catalog's own hash.
  // Only a marked snapshot, whose bytes are unverified, checks it here.
  if (marked) assertValidationSnapshotCatalogIdentity(envelope);
  return {
    envelope,
    canonicalJson: persistedIdentity.canonicalJson,
    snapshotHash: marked ? expected.snapshotHash : persistedIdentity.sha256,
    payloadBytes,
    ...(pinForRuleExecution && marked
      ? { legacySnapshot: { envelope: persisted, sha256: expected.snapshotHash, payloadBytes } }
      : {}),
  };
}

export function decodeValidationSnapshotWithLineage(
  persisted: unknown,
  expected: ValidationSnapshotRelationalLineage & Pick<EncodedValidationSnapshot, 'snapshotHash' | 'payloadBytes'>,
  pinForRuleExecution = false,
): DecodedValidationSnapshot {
  const decoded = decodeValidationSnapshot(persisted, expected, pinForRuleExecution);
  assertValidationSnapshotIdentityMatchesRow(decoded.envelope.data, expected);
  return decoded;
}

/**
 * The snapshot identities that validation, review and authoring compare against
 * relational lineage, read without transferring the full snapshot envelope.
 *
 * These fields sit at the top level of `data` in every envelope version. The
 * projection is derived from the envelope body schema, so the schema, the SQL
 * and the decoder cannot drift apart.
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
 * The named fields of one jsonb object, absent ones as null. They come from one
 * expression, because PostgreSQL detoasts the whole stored value again for each
 * separate path into it.
 */
function jsonbFieldsProjection(object: SQL, keys: readonly string[]): SQL<unknown> {
  const columns = sql.join(keys.map((key) => sql`${sql.identifier(key)} jsonb`), sql`, `);
  return sql<unknown>`(select to_jsonb(fields) from jsonb_to_record(${object}) as fields(${columns}))`;
}

/**
 * The identity copy inside a snapshot row's envelope, for `decodeValidationSnapshotIdentity`.
 * A body that is not an object projects to nulls instead of failing the query, so a scan
 * over several rows rejects only the malformed one. `offset 0` keeps the body one value.
 */
export const validationSnapshotEnvelopeIdentity = jsonbFieldsProjection(
  sql`(select case when jsonb_typeof(envelope.body) = 'object' then envelope.body end
    from (select ${workshopValidationSnapshots.contentEnvelope} -> 'data' as body offset 0) as envelope)`,
  Object.keys(validationSnapshotIdentitySchema.shape),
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
  envelopeIdentity: unknown,
  lineage: ValidationSnapshotRelationalLineage,
): ValidationSnapshotIdentity {
  const parsed = validationSnapshotIdentitySchema.safeParse(envelopeIdentity);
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
  return sql<unknown>`case when ${envelope} is null then null else jsonb_build_object(
    'schemaVersion', ${envelope} -> 'schemaVersion',
    'data', ${jsonbFieldsProjection(sql`${envelope} -> 'data'`, validationReportMetadataFields)}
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
