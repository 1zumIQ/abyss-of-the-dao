import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { and, eq, ne, sql } from 'drizzle-orm';

import {
  publicationAttemptDataSchemaV1,
  type PublicationAttemptDataV1,
} from '@daoyuan/publication/domain/attempt';
import {
  publicationObjectLedgerSchema,
  type PublicationObjectLedger,
} from '@daoyuan/publication/domain';
import type { FrozenPublicationPlan } from '@daoyuan/publication/domain/build-plan';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPublicationAttempts,
  workshopRegistryPublicationRequests,
  workshopReleasePublicationLineage,
  workshopReleasePublicationObjectLineage,
  workshopReleasePublications,
} from '@daoyuan/database/workshop/schema';

import {
  decodePersistedPublicationBuildPlan,
  decodePersistedPublicationFailure,
} from '../canonical';
import type {
  PublicationFence,
  PublicationPersistenceResult,
  PublicationPlanningRead,
} from '../persistence';

export const success = <Value>(value: Value): PublicationPersistenceResult<Value> => ({
  ok: true,
  value,
});

export const failure = <Value = never>(
  code: Exclude<PublicationPersistenceResult<Value>, { ok: true }>['code'],
  cause?: unknown,
): PublicationPersistenceResult<Value> => ({
  ok: false, code, ...(cause === undefined ? {} : { cause }),
});

export function canonicalEqual(left: unknown, right: unknown): boolean {
  try {
    return requireCanonicalJson(left) === requireCanonicalJson(right);
  } catch {
    return false;
  }
}

export function iso(value: Date): string {
  return value.toISOString();
}

export async function readStatementTimestamp(
  transaction: WorkshopDatabaseTransaction,
): Promise<string> {
  const [row] = await transaction.select({
    // Reuse the timestamp column decoder for the raw expression. Round upward
    // so replaying the value into a later guarded statement cannot move time
    // behind a previous microsecond-precision database update.
    timestamp: sql<Date>`date_trunc('milliseconds', statement_timestamp())
      + interval '1 millisecond'`
      .mapWith(workshopReleasePublications.updatedAt),
  }).from(sql`(select 1) as workshop_publication_clock`);
  if (!row) throw new TypeError('Publication database clock row is missing');
  return iso(row.timestamp);
}

export type PublicationRow = typeof workshopReleasePublicationLineage.$inferSelect;
const publicationStateColumns = {
  releasePublicationId: workshopReleasePublicationLineage.releasePublicationId,
  status: workshopReleasePublicationLineage.status,
  activeAttemptId: workshopReleasePublicationLineage.activeAttemptId,
  objectPlanSealedAt: workshopReleasePublicationLineage.objectPlanSealedAt,
  objectPlanHash: workshopReleasePublicationLineage.objectPlanHash,
  objectPlanCount: workshopReleasePublicationLineage.objectPlanCount,
  inputHash: workshopReleasePublicationLineage.inputHash,
  plannedReleaseId: workshopReleasePublicationLineage.plannedReleaseId,
  approvalDecisionId: workshopReleasePublicationLineage.approvalDecisionId,
  submissionId: workshopReleasePublicationLineage.submissionId,
  packageRecordId: workshopReleasePublicationLineage.packageRecordId,
  workItemId: workshopReleasePublicationLineage.workItemId,
  snapshotId: workshopReleasePublicationLineage.snapshotId,
  snapshotHash: workshopReleasePublicationLineage.snapshotHash,
  validationRunId: workshopReleasePublicationLineage.validationRunId,
  rulesetVersion: workshopReleasePublicationLineage.rulesetVersion,
  reportHash: workshopReleasePublicationLineage.reportHash,
  contentHash: workshopReleasePublicationLineage.contentHash,
  packageId: workshopReleasePublicationLineage.packageId,
  version: workshopReleasePublicationLineage.version,
  baseReleaseId: workshopReleasePublicationLineage.baseReleaseId,
};
export type PublicationStateRow = Pick<PublicationRow, keyof typeof publicationStateColumns>;
export type AttemptRow = typeof workshopPublicationAttempts.$inferSelect;
export type ObjectRow = typeof workshopReleasePublicationObjectLineage.$inferSelect;

type PublicationLineageColumns = Pick<PublicationRow,
  | 'plannedReleaseId'
  | 'releasePublicationId'
  | 'approvalDecisionId'
  | 'submissionId'
  | 'packageRecordId'
  | 'workItemId'
  | 'snapshotId'
  | 'snapshotHash'
  | 'validationRunId'
  | 'rulesetVersion'
  | 'reportHash'
  | 'contentHash'
  | 'packageId'
  | 'version'
  | 'baseReleaseId'
>;

/** Whether a frozen plan names exactly the publication's relational approval lineage. */
export function publicationPlanMatchesLineage(
  row: PublicationLineageColumns,
  plan: Pick<FrozenPublicationPlan, 'plannedReleaseId' | 'sourceLineage'>,
): boolean {
  return row.plannedReleaseId === plan.plannedReleaseId
    && row.releasePublicationId === plan.sourceLineage.releasePublicationId
    && row.approvalDecisionId === plan.sourceLineage.approvalDecisionId
    && row.submissionId === plan.sourceLineage.submissionId
    && row.packageRecordId === plan.sourceLineage.packageRecordId
    && row.workItemId === plan.sourceLineage.workItemId
    && row.snapshotId === plan.sourceLineage.snapshotId
    && row.snapshotHash === plan.sourceLineage.snapshotHash
    && row.validationRunId === plan.sourceLineage.validationRunId
    && row.rulesetVersion === plan.sourceLineage.rulesetVersion
    && row.reportHash === plan.sourceLineage.reportHash
    && row.contentHash === plan.sourceLineage.contentHash
    && row.packageId === plan.sourceLineage.packageId
    && row.version === plan.sourceLineage.version
    && row.baseReleaseId === plan.sourceLineage.baseReleaseId;
}

export function decodePlanEnvelope(row: PublicationRow): PublicationPlanningRead['buildPlan'] {
  const plan = decodePersistedPublicationBuildPlan(
    row.inputEnvelope,
    row.inputHash,
  ).data;
  if (!publicationPlanMatchesLineage(row, plan)) {
    throw new TypeError('Publication build plan lineage is invalid');
  }
  return Object.freeze({
    data: plan,
    envelope: row.inputEnvelope,
    hash: row.inputHash,
  });
}

export function decodePlan(row: PublicationRow) {
  return decodePlanEnvelope(row).data;
}

export function mapAttempt(row: AttemptRow): PublicationAttemptDataV1 {
  if (
    (row.failureEnvelope === null) !== (row.failureHash === null)
  ) {
    throw new TypeError('Publication attempt failure identity is invalid');
  }
  const failureEnvelope = row.failureEnvelope === null
    ? null
    : decodePersistedPublicationFailure(row.failureEnvelope, row.failureHash!);
  return publicationAttemptDataSchemaV1.parse({
    attemptId: row.attemptId,
    releasePublicationId: row.releasePublicationId,
    reason: row.reason,
    initiatedByProfileId: row.initiatedByProfileId,
    status: row.status,
    createdAt: iso(row.createdAt),
    startedAt: row.startedAt === null ? null : iso(row.startedAt),
    finishedAt: row.finishedAt === null ? null : iso(row.finishedAt),
    failure: failureEnvelope,
  });
}

function destinationFromRow(row: ObjectRow) {
  if (
    row.url === null
    || row.etag === null
    || row.contentType === null
  ) return null;
  return row.store === 'private'
    ? {
        store: 'private' as const,
        url: row.url,
        etag: row.etag,
        contentType: row.contentType,
      }
    : row.downloadUrl === null
      ? null
      : {
          store: 'public' as const,
          url: row.url,
          downloadUrl: row.downloadUrl,
          etag: row.etag,
          contentType: row.contentType,
        };
}

function objectDescriptor(row: ObjectRow) {
  if (row.kind === 'artifact') {
    return {
      kind: 'artifact' as const,
      sha256: row.sha256,
      byteLength: row.byteLength,
    };
  }
  if (
    row.assetId === null
    || row.blobId === null
    || row.width === null
    || row.height === null
    || row.blurDataUrl === null
  ) {
    throw new TypeError('Publication asset descriptor is incomplete');
  }
  return {
    kind: 'asset' as const,
    assetId: `asset_${row.assetId}`,
    normalizerVersion: row.normalizerVersion,
    blobId: row.blobId,
    sha256: row.sha256,
    mimeType: row.mimeType,
    width: row.width,
    height: row.height,
    byteLength: row.byteLength,
    blurDataURL: row.blurDataUrl,
  };
}

export function mapObject(row: ObjectRow): PublicationObjectLedger {
  return publicationObjectLedgerSchema.parse({
    objectId: row.objectId,
    releasePublicationId: row.releasePublicationId,
    ordinal: row.ordinal,
    buildPlanHash: row.buildPlanHash,
    objectInventoryHash: row.objectInventoryHash,
    owner: {
      packageRecordId: row.packageRecordId,
      packageId: row.packageId,
      version: row.version,
    },
    environment: row.environment,
    store: row.store,
    storeIdentity: row.storeIdentity,
    publicOrigin: row.publicOrigin,
    pathname: row.pathname,
    object: objectDescriptor(row),
    status: row.status,
    destination: destinationFromRow(row),
    createdAt: iso(row.createdAt),
    writtenAt: row.writtenAt === null ? null : iso(row.writtenAt),
    verifiedAt: row.verifiedAt === null ? null : iso(row.verifiedAt),
    updatedAt: iso(row.updatedAt),
  });
}

export function exactFence(row: PublicationStateRow, fence: PublicationFence): boolean {
  return row.status === 'running'
    && row.releasePublicationId === fence.releasePublicationId
    && row.activeAttemptId === fence.attemptId;
}

async function lockPublicationIdentity(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
): Promise<boolean> {
  const [locked] = await transaction.select({
    releasePublicationId: workshopReleasePublications.releasePublicationId,
  }).from(workshopReleasePublications).where(eq(
    workshopReleasePublications.releasePublicationId,
    releasePublicationId,
  )).for('update');
  return locked !== undefined;
}

/** Attempt and object-ledger checks do not need the frozen catalog/build plan. */
export async function lockPublicationState(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
): Promise<PublicationStateRow | null> {
  if (!await lockPublicationIdentity(transaction, releasePublicationId)) return null;
  const [row] = await transaction.select(publicationStateColumns).from(
    workshopReleasePublicationLineage,
  ).where(eq(workshopReleasePublicationLineage.releasePublicationId, releasePublicationId));
  return row ?? null;
}

export async function lockPublication(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
): Promise<PublicationRow | null> {
  if (!await lockPublicationIdentity(transaction, releasePublicationId)) return null;
  const [row] = await transaction.select().from(
    workshopReleasePublicationLineage,
  ).where(eq(
    workshopReleasePublicationLineage.releasePublicationId,
    releasePublicationId,
  ));
  return row ?? null;
}

export async function lockAttempt(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
  attemptId: string,
): Promise<AttemptRow | null> {
  const [row] = await transaction.select().from(workshopPublicationAttempts).where(and(
    eq(workshopPublicationAttempts.releasePublicationId, releasePublicationId),
    eq(workshopPublicationAttempts.attemptId, attemptId),
  )).for('update');
  return row ?? null;
}


export function registryHandoffRequestCondition(
  releasePublicationId: string | typeof workshopReleasePublications.releasePublicationId,
) {
  return and(
    eq(workshopRegistryPublicationRequests.releasePublicationId, releasePublicationId),
    eq(workshopRegistryPublicationRequests.kind, 'release_published'),
    ne(workshopRegistryPublicationRequests.status, 'failed'),
  );
}

/** Called under the publication row lock shared with Registry preparation. */
export async function readRegistryHandoffRequestId(
  transaction: WorkshopDatabaseTransaction,
  releasePublicationId: string,
): Promise<string | null> {
  const [request] = await transaction.select({
    requestId: workshopRegistryPublicationRequests.requestId,
  }).from(workshopRegistryPublicationRequests)
    .where(registryHandoffRequestCondition(releasePublicationId)).limit(1);
  return request?.requestId ?? null;
}
