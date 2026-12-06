import 'server-only';

import { timingSafeEqual } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { sql, type SQL } from 'drizzle-orm';
import { z } from 'zod';

import {
  MAX_SUBMISSION_REVIEW_QUEUE_SUMMARY_BYTES,
  submissionContentCodec,
  submissionReviewQueueSummaryCodec,
  type StoredSubmissionContentData,
} from '@daoyuan/domain/submission/content';
import { decodePinnedValidationSnapshot } from '@daoyuan/domain/submission/materialize';
import { hasLegacyEntryContentMarkers } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  ValidationSnapshotSchemaVersion,
  validationSnapshotCodec,
  validationSnapshotDataSchemaV1Base,
  type StoredValidationSnapshotData,
} from '@daoyuan/domain/submission/validation-snapshot';
import {
  MAX_VALIDATION_REPORT_FINDINGS,
  validationExecutionReportCodec,
  completedValidationExecutionReportSchemaV1,
  failedValidationExecutionReportSchemaV1,
  validationSnapshotMatchesRowLineage,
  type ValidationExecutionReportDataV1,
  type ValidationSnapshotRelationalLineage,
} from '@daoyuan/validation/domain';
import { validationFindingSchemaV1, type ValidationFindingV1, type ValidationLocatorV1 } from '@daoyuan/rules/findings';
import { WORKSHOP_RELEASE_ENTRY_ID_PATTERN } from '@daoyuan/content/workshop-identity';
import { canonicalJsonIdentity, canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import { workshopValidationSnapshots } from '@daoyuan/database/workshop/schema';

import { deepFreeze } from './deep-freeze';

export class ValidationCanonicalError extends Error {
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

export function sha256CanonicalJson(value: unknown): Readonly<{
  canonicalJson: string;
  sha256: string;
}> {
  const { canonicalJson, sha256 } = canonicalJsonIdentity(value);
  return Object.freeze({ canonicalJson, sha256 });
}

function equalHash(actual: string, expected: string): boolean {
  const actualBytes = Buffer.from(actual, 'hex');
  const expectedBytes = Buffer.from(expected, 'hex');
  return actualBytes.byteLength === expectedBytes.byteLength
    && timingSafeEqual(actualBytes, expectedBytes);
}

type EncodedValidationSnapshot = Readonly<{
  envelope: typeof validationSnapshotCodec.currentSchema['_output'];
  canonicalJson: string;
  snapshotHash: string;
  payloadBytes: number;
}>;

function assertValidationSnapshotCatalogIdentity(
  envelope: typeof validationSnapshotCodec.currentSchema['_output'],
): void {
  const catalogHash = sha256CanonicalJson(envelope.data.trustedCatalog).sha256;
  if (!equalHash(catalogHash, envelope.data.catalogHash)) {
    throw new ValidationCanonicalError('CATALOG_HASH_MISMATCH');
  }
}

export function encodeValidationSnapshot(
  snapshot: StoredValidationSnapshotData,
): EncodedValidationSnapshot {
  const envelope = validationSnapshotCodec.currentSchema.parse({
    schemaVersion: ValidationSnapshotSchemaVersion,
    data: snapshot,
  });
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
  expected: Readonly<{
    snapshotHash: string;
    payloadBytes: number;
  }>,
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
  if (!marked && !equalHash(persistedIdentity.sha256, expected.snapshotHash)) {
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
  expected: Readonly<{
    snapshotHash: string;
    payloadBytes: number;
    packageRecordId: string;
    workItemId: string;
    draftId: string;
    revision: number;
    sourceDraftHash: string;
  }>,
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

export function decodeValidationSnapshotIdentity(
  row: ValidationSnapshotIdentityRow,
): ValidationSnapshotIdentity {
  const parsed = validationSnapshotIdentitySchema.safeParse(Object.fromEntries(
    validationSnapshotIdentityFields.map(({ key, rowKey }) => [key, row[rowKey]]),
  ));
  if (!parsed.success) {
    throw new ValidationCanonicalError('SNAPSHOT_LINEAGE_MISMATCH', { cause: parsed.error });
  }
  return parsed.data;
}


/**
 * Keeps the invariant `decodeValidationSnapshotWithLineage` enforced while it
 * held the whole envelope: the envelope's identity copies equal their own row.
 * Callers that project the identity run this instead of relying on the body.
 */
export function assertValidationSnapshotIdentityMatchesRow(
  identity: ValidationSnapshotIdentity,
  lineage: ValidationSnapshotRelationalLineage,
): void {
  if (!validationSnapshotMatchesRowLineage(identity, lineage)) {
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

export function encodeValidationExecutionReport(
  report: ValidationExecutionReportDataV1,
) {
  const envelope = deepFreeze(validationExecutionReportCodec.encode(report));
  const encoded = sha256CanonicalJson(envelope);
  return Object.freeze({
    envelope,
    canonicalJson: encoded.canonicalJson,
    reportHash: encoded.sha256,
  });
}

// The hash step has already admitted strict JSON. Only specialize plain entry
// locators; the persisted schema handles text ranges and every other area.
const simplePointer = /^(?:\/(?:[^~/]|~0|~1)*)*$/u;

function entryLocator(value: unknown): ValidationLocatorV1 | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const row = value as Record<string, unknown>;
  if (row.area !== 'entries' || !row.target || typeof row.target !== 'object' || Array.isArray(row.target)) return;
  const target = row.target as Record<string, unknown>;
  if (target.kind !== 'entry' || Object.keys(target).length !== 2
    || typeof target.entryId !== 'string' || !WORKSHOP_RELEASE_ENTRY_ID_PATTERN.test(target.entryId)) return;
  const pointer = row.pointer;
  if (Object.keys(row).length !== (pointer === undefined ? 2 : 3)
    || (pointer !== undefined && (typeof pointer !== 'string' || !simplePointer.test(pointer)))) return;
  const entry = Object.freeze({ kind: 'entry' as const, entryId: target.entryId });
  return Object.freeze(pointer === undefined ? { area: 'entries', target: entry } : { area: 'entries', target: entry, pointer });
}

const findingShape = validationFindingSchemaV1.shape;
const reportFieldCount = Object.keys(completedValidationExecutionReportSchemaV1.shape).length;
function tryDecodeReport(input: unknown): typeof validationExecutionReportCodec.currentSchema['_output'] | undefined {
  if (!input || typeof input !== 'object' || Object.keys(input).length !== 2) return;
  const head = validationReportMetadataEnvelopeSchemaV1.safeParse(input);
  if (!head.success) return;
  const data = (input as { data: Record<string, unknown> }).data;
  if (head.data.data.status === 'failed') {
    if (Object.keys(data).length === Object.keys(failedValidationExecutionReportSchemaV1.shape).length) return { schemaVersion: head.data.schemaVersion, data: head.data.data };
    return;
  }
  if (Object.keys(data).length !== reportFieldCount) return;
  const raw = data.findings;
  if (!Array.isArray(raw) || raw.length > MAX_VALIDATION_REPORT_FINDINGS) return;
  const findings: ValidationFindingV1[] = [];
  const counts = { error: 0, warning: 0, info: 0 };
  let previous: ValidationFindingV1 | undefined;
  for (const value of raw as unknown[]) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 8) return;
    const row = value as Record<string, unknown>;
    const { source, ruleId, ruleVersion, severity, code, message, relatedLocators } = row;
    if (source !== 'validation' || (severity !== 'error' && severity !== 'warning' && severity !== 'info')
      || typeof ruleId !== 'string' || typeof ruleVersion !== 'string' || typeof code !== 'string' || typeof message !== 'string'
      || !Array.isArray(relatedLocators) || relatedLocators.length > 32) return;
    if ((ruleId !== previous?.ruleId && !findingShape.ruleId.safeParse(ruleId).success)
      || (ruleVersion !== previous?.ruleVersion && !findingShape.ruleVersion.safeParse(ruleVersion).success)
      || (code !== previous?.code && !findingShape.code.safeParse(code).success)
      || (message !== previous?.message && !findingShape.message.safeParse(message).success)) return;
    const locator = entryLocator(row.locator);
    if (!locator) return;
    const related: ValidationLocatorV1[] = [];
    for (const item of relatedLocators as unknown[]) {
      const parsed = entryLocator(item);
      if (!parsed) return;
      related.push(parsed);
    }
    counts[severity]++;
    Object.freeze(related);
    previous = Object.freeze({ source, ruleId, ruleVersion, code, severity, message, locator, relatedLocators: related });
    findings.push(previous);
  }
  const { summary, ...metadata } = head.data.data;
  if (summary.errorCount !== counts.error || summary.warningCount !== counts.warning || summary.infoCount !== counts.info) return;
  Object.freeze(findings);
  return { schemaVersion: head.data.schemaVersion, data: { ...metadata, findings, summary } };
}

/** Verifies the persisted report bytes once; the parsed envelope is not hashed again. */
export function decodeValidationExecutionReport(
  persisted: unknown,
  expectedReportHash: string,
) {
  const reportHash = canonicalJsonSha256(persisted);
  if (!equalHash(reportHash, expectedReportHash)) {
    throw new ValidationCanonicalError('REPORT_HASH_MISMATCH');
  }
  // The shipped report lineage is V1 with an identity migration. Its persisted
  // schema already owns and validates the complete tree. A future report
  // version or migration must update this current-envelope path explicitly.
  return Object.freeze({
    envelope: deepFreeze(tryDecodeReport(persisted) ?? validationExecutionReportCodec.persistedSchema.parse(persisted)),
    reportHash,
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
  const canonicalJson = requireCanonicalJson(envelope);
  const payloadBytes = Buffer.byteLength(canonicalJson, 'utf8');
  if (payloadBytes > MAX_SUBMISSION_REVIEW_QUEUE_SUMMARY_BYTES) {
    throw new TypeError('Submission review queue summary exceeds its byte limit');
  }
  return Object.freeze({ envelope, canonicalJson, payloadBytes });
}
