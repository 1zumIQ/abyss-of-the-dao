import 'server-only';

import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  not,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';

import {
  WORKSHOP_PRIVATE_OBJECT_GC_REPROCESS_EVENT_TYPE,
  WORKSHOP_PUBLICATION_CLEANUP_REPROCESS_EVENT_TYPE,
  WORKSHOP_SCRIPT_REVIEW_REPORT_CLEANUP_REPROCESS_EVENT_TYPE,
  WORKSHOP_UPLOAD_EXPIRY_REPROCESS_EVENT_TYPE,
  WorkshopCleanupAdministrationError,
  privateObjectGcReprocessAuditCodec,
  publicationCleanupReprocessAuditCodec,
  scriptReviewReportCleanupReprocessAuditCodec,
  uploadExpiryReprocessAuditCodec,
  workshopPrivateObjectCleanupItemSchemaV2,
  workshopPrivateObjectCleanupReadModelSchemaV2,
  workshopPublicationCleanupItemSchemaV2,
  workshopPublicationCleanupReadModelSchemaV2,
  workshopScriptReviewReportCleanupItemSchemaV2,
  workshopScriptReviewReportCleanupReadModelSchemaV2,
  workshopUploadCleanupItemSchemaV1,
  workshopUploadCleanupReadModelSchemaV1,
  type ListWorkshopPrivateObjectCleanupQueryV1,
  type ListWorkshopPublicationCleanupQueryV1,
  type ListWorkshopScriptReviewReportCleanupQueryV1,
  type ListWorkshopUploadCleanupQueryV1,
  type WorkshopPrivateObjectCleanupItemV2,
  type WorkshopPublicationCleanupItemV2,
  type WorkshopScriptReviewReportCleanupItemV2,
  type WorkshopUploadCleanupItemV1,
  type WorkshopUploadCleanupReprocessViewV1,
  type WorkshopPrivateObjectCleanupReprocessViewV2,
  type WorkshopPublicationCleanupReprocessViewV2,
  type WorkshopScriptReviewReportCleanupReprocessViewV2,
} from '@daoyuan/workshop-administration/domain';
import { requireWorkshopCapability } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import { lockWorkshopActorWithProfile } from '@daoyuan/workshop-governance/identity/server/actor-profile-lock';
import { LATEST_RELEASE_ORDER } from '@daoyuan/workshop-governance/identity/server/latest-release';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  decodeWorkshopCleanupOutboxPayload,
  scheduleAssetExpiryCleanup,
  scheduleAssetGcCleanup,
  schedulePublicationCleanup,
  scheduleScriptReviewReportCleanup,
} from '@daoyuan/database/workshop/cleanup-outbox';
import type { WorkshopCleanupOutboxTopic } from '@daoyuan/database/workshop/cleanup-outbox/messages';
import { timestampMilliseconds, type WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopBlobCleanupBatches,
  workshopCleanupOutbox,
  workshopImageUploadIntents,
  workshopPackageReleases,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopPublisherProfiles,
  workshopSecurityAuditEvents,
} from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import {
  type WorkshopCleanupAdministrationPersistence,
  type WorkshopCleanupReprocessRecord,
} from './persistence';

/**
 * Operations owned by the Assets and Publication capabilities that cleanup
 * administration composes. The delivery composition supplies them, so
 * Governance does not depend on either capability's implementation.
 */
export type WorkshopCleanupAdministrationCollaborators = Readonly<{
  /** Moves an unreferenced private image to pending deletion within the transaction. */
  transitionPrivateImageToPendingDelete: (
    transaction: WorkshopDatabaseTransaction,
    privateObjectId: string,
    transitionedAt: Date,
  ) => Promise<unknown>;
  /** Assets' condition that a ready upload may still attach the queried object. */
  privateObjectHeldByReadyUpload: (transaction: WorkshopDatabaseTransaction) => SQL;
  /** Verifies and decodes a persisted publication failure against its identity hash. */
  decodePublicationFailure: (
    persisted: unknown,
    expectedHash: string,
  ) => Readonly<{ data: Readonly<{ safeMessage: string }> }>;
}>;

/** A deleted package whose pending Script Review report deletions are overdue. */
export type WorkshopScriptReviewReportCleanupOverduePackage = Readonly<{
  packageRecordId: string;
  /** The package's oldest pending retry time, at millisecond precision. */
  plannedAt: Date;
  pendingReportCount: number;
  /** When a pending report last failed, or null before any failure. */
  latestFailureAt: Date | null;
  /** The code of that latest failure. */
  failureCode: string | null;
}>;

/**
 * Script Review owns the report cleanup ledger. The delivery composition
 * supplies these reads, so Governance keeps only recovery audit, Outbox
 * handoff and the administration contracts.
 */
export type WorkshopScriptReviewReportCleanupCollaborators = Readonly<{
  /** Packages with a pending report due at or before `cutoff`, ordered by plan time then ID. */
  listOverdueScriptReviewReportCleanupPackages: (
    transaction: WorkshopDatabaseTransaction,
    query: Readonly<{
      cutoff: Date;
      cursor: Readonly<{ plannedAt: Date; packageRecordId: string }> | null;
      limit: number;
      packageRecordId: string | null;
    }>,
  ) => Promise<readonly WorkshopScriptReviewReportCleanupOverduePackage[]>;
  /** Locks a deleted package's report rows; null when the ledger has none for it. */
  lockScriptReviewReportCleanupPackage: (
    transaction: WorkshopDatabaseTransaction,
    packageRecordId: string,
  ) => Promise<Readonly<{ pendingReportCount: number }> | null>;
}>;

/** What the stalled-item count reads beside the cleanup tables. */
export type WorkshopStalledCleanupReaders = Pick<
  WorkshopScriptReviewReportCleanupCollaborators,
  'listOverdueScriptReviewReportCleanupPackages'
> & Pick<WorkshopCleanupAdministrationCollaborators, 'privateObjectHeldByReadyUpload'>;

type PublicationFailureDecoder = WorkshopCleanupAdministrationCollaborators['decodePublicationFailure'];

const RECONCILIATION_WINDOW_MS = 2 * 60 * 60 * 1_000;

/** The deleted package has no name left, so every reprocess reply shares one title. */
const SCRIPT_REVIEW_REPORT_REPROCESS_TITLE = {
  linked: () => 'Script analysis reports of deleted content',
  unlinked: 'Script analysis reports of deleted content',
} as const;

function notFound(): WorkshopCleanupAdministrationError {
  return new WorkshopCleanupAdministrationError(
    'CLEANUP_RESOURCE_NOT_FOUND',
    'The Workshop cleanup resource does not exist',
  );
}

function stateConflict(): WorkshopCleanupAdministrationError {
  return new WorkshopCleanupAdministrationError(
    'CLEANUP_STATE_CONFLICT',
    'The Workshop cleanup resource is no longer eligible for reprocessing',
  );
}

function mutationIdConflict(): WorkshopCleanupAdministrationError {
  return new WorkshopCleanupAdministrationError(
    'MUTATION_ID_CONFLICT',
    'The Workshop cleanup mutation ID was used for another command',
  );
}

function integrityFailure(message: string, cause?: unknown): WorkshopCleanupAdministrationError {
  return new WorkshopCleanupAdministrationError(
    'CLEANUP_DATA_INTEGRITY_FAILED',
    message,
    { cause },
  );
}

function overdueCutoff(now: Date): Date {
  return new Date(now.getTime() - RECONCILIATION_WINDOW_MS);
}

function safeFailureCode(value: string | null): string | null {
  return value !== null && /^[A-Z][A-Z0-9_]{0,63}$/u.test(value) ? value : null;
}

function uploadPlannedAt() {
  return timestampMilliseconds(workshopImageUploadIntents.uploadDeadlineAt);
}

function privateObjectPlannedAt() {
  return timestampMilliseconds(sql`case
    when ${workshopPrivateImageObjects.state} = 'active'
      then ${workshopPrivateImageObjects.unreferencedAt}
    else ${workshopPrivateImageObjects.pendingDeleteAt}
  end`, workshopPrivateImageObjects.updatedAt);
}

function publicationPlannedAt() {
  return timestampMilliseconds(workshopBlobCleanupBatches.requestedAt);
}

function uploadIssueConditions(
  environment: WorkshopDeploymentEnvironment,
  now: Date,
) {
  const plannedAt = uploadPlannedAt();
  return and(
    eq(workshopImageUploadIntents.environment, environment),
    lte(plannedAt, now),
    or(
      eq(workshopImageUploadIntents.state, 'reserved'),
      eq(workshopImageUploadIntents.state, 'processing'),
      eq(workshopImageUploadIntents.state, 'ready'),
    ),
  );
}

function privateObjectIssueConditions(
  environment: WorkshopDeploymentEnvironment,
  now: Date,
  heldByReadyUpload: SQL,
) {
  const plannedAt = privateObjectPlannedAt();
  return and(
    eq(workshopPrivateImageObjects.environment, environment),
    eq(workshopPrivateImageObjects.referenceCount, 0),
    isNull(workshopPrivateImageObjects.quotaReleasedAt),
    lte(plannedAt, now),
    or(
      and(
        eq(workshopPrivateImageObjects.state, 'active'),
        inArray(workshopImageUploadIntents.state, ['attached', 'expired']),
        isNull(workshopPrivateImageObjects.deletedAt),
        sql`${workshopPrivateImageObjects.unreferencedAt} is not null`,
        not(heldByReadyUpload),
      ),
      and(
        eq(workshopPrivateImageObjects.state, 'pending_delete'),
        sql`${workshopPrivateImageObjects.pendingDeleteAt} is not null`,
      ),
    ),
  );
}

function publicationIssueConditions(
  environment: WorkshopDeploymentEnvironment,
  now: Date,
) {
  return and(
    eq(workshopBlobCleanupBatches.environment, environment),
    lte(publicationPlannedAt(), overdueCutoff(now)),
    or(
      inArray(workshopBlobCleanupBatches.status, [
        'waiting_for_workflows',
        'pending',
      ]),
      and(
        eq(workshopBlobCleanupBatches.status, 'failed'),
        sql`${workshopBlobCleanupBatches.failureEnvelope}
          #>> '{data,retryable}' = 'true'`,
      ),
    ),
  );
}

/**
 * The work and account columns every lane reads: the package, its latest release's display name,
 * and the owning account's last known name and username.
 */
function issueOwnerColumns() {
  return {
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    workTitle: sql<string | null>`(
      select ${workshopPackageReleases.displayName}
      from ${workshopPackageReleases}
      where ${workshopPackageReleases.packageRecordId} = ${workshopPackages.packageRecordId}
      order by ${sql.join([...LATEST_RELEASE_ORDER], sql`, `)}
      limit 1
    )`,
    publisherId: workshopPublisherProfiles.publisherId,
    publisherDisplayName: workshopPublisherProfiles.lastKnownDisplayName,
    publisherUsername: workshopPublisherProfiles.lastKnownUsername,
  } as const;
}

type IssueOwnerRow = Readonly<{
  packageRecordId: string | null;
  packageId: string | null;
  workTitle: string | null;
  publisherId: string | null;
  publisherDisplayName: string | null;
  publisherUsername: string | null;
}>;

function issueOwners(row: IssueOwnerRow) {
  if (
    row.publisherId !== null
    && (row.publisherDisplayName === null || row.publisherUsername === null)
  ) {
    throw integrityFailure('Cleanup item publisher profile is incomplete');
  }
  return {
    work: row.packageRecordId === null || row.packageId === null ? null : {
      packageRecordId: row.packageRecordId,
      packageId: row.packageId,
      title: row.workTitle,
    },
    publisher: row.publisherId === null ? null : {
      publisherId: row.publisherId,
      displayName: row.publisherDisplayName!,
      username: row.publisherUsername!,
    },
  };
}

/**
 * The shipped item shape a reprocess reply carries back: an English title naming the package ID,
 * and the package ID and publisher name as raw labels.
 */
function reprocessView<Item extends Readonly<{
  work: Readonly<{ packageId: string }> | null;
  publisher: Readonly<{ displayName: string }> | null;
}>>(
  item: Item,
  title: Readonly<{ linked: (packageId: string) => string; unlinked: string }>,
) {
  const { work, publisher, ...progress } = item;
  return {
    ...progress,
    title: work ? title.linked(work.packageId) : title.unlinked,
    packageLabel: work?.packageId ?? null,
    publisherLabel: publisher?.displayName ?? null,
  };
}

const UPLOAD_REPROCESS_TITLE = {
  linked: (packageId: string) => `Image upload for ${packageId}`,
  unlinked: 'Image upload without a linked package',
} as const;
const PRIVATE_OBJECT_REPROCESS_TITLE = {
  linked: (packageId: string) => `Private resource for ${packageId}`,
  unlinked: 'Private resource without a linked package',
} as const;
const PUBLICATION_REPROCESS_TITLE = {
  linked: (packageId: string) => `Published resource for ${packageId}`,
  unlinked: 'Published resource for a removed package',
} as const;

type UploadIssueRow = IssueOwnerRow & Readonly<{
  uploadIntentId: string;
  state: string;
  plannedAt: Date;
  outboxId: string | null;
}>;

function projectUploadIssue(row: UploadIssueRow, now: Date): WorkshopUploadCleanupItemV1 {
  return workshopUploadCleanupItemSchemaV1.parse({
    uploadIntentId: row.uploadIntentId,
    ...issueOwners(row),
    state: row.state,
    plannedAt: row.plannedAt.toISOString(),
    overdueMilliseconds: Math.max(0, now.getTime() - row.plannedAt.getTime()),
    scheduling: row.outboxId !== null,
  });
}

type PrivateObjectIssueRow = IssueOwnerRow & Readonly<{
  privateObjectId: string;
  state: string;
  plannedAt: Date;
  updatedAt: Date;
  failureCode: string | null;
  outboxId: string | null;
}>;

function projectPrivateObjectIssue(
  row: PrivateObjectIssueRow,
  now: Date,
): WorkshopPrivateObjectCleanupItemV2 {
  return workshopPrivateObjectCleanupItemSchemaV2.parse({
    privateObjectId: row.privateObjectId,
    ...issueOwners(row),
    state: row.state,
    plannedAt: row.plannedAt.toISOString(),
    overdueMilliseconds: Math.max(0, now.getTime() - row.plannedAt.getTime()),
    latestFailureAt: row.failureCode !== null ? row.updatedAt.toISOString() : null,
    failureSummary: safeFailureCode(row.failureCode),
    scheduling: row.outboxId !== null,
  });
}

type PublicationIssueRow = IssueOwnerRow & Readonly<{
  cleanupBatchId: string;
  state: string;
  plannedAt: Date;
  latestFailureAt: Date | null;
  failureEnvelope: unknown | null;
  failureHash: string | null;
  outboxId: string | null;
}>;

function decodePublicationFailureEvidence(
  decodePublicationFailure: PublicationFailureDecoder,
  envelope: unknown | null,
  expectedHash: string | null,
) {
  if ((envelope === null) !== (expectedHash === null)) {
    throw integrityFailure('Publication cleanup failure identity is incomplete');
  }
  if (envelope === null) return null;
  try {
    return decodePublicationFailure(envelope, expectedHash!);
  } catch (cause) {
    throw integrityFailure('Publication cleanup failure evidence is invalid', cause);
  }
}

function projectPublicationIssue(
  decodePublicationFailure: PublicationFailureDecoder,
  row: PublicationIssueRow,
  now: Date,
): WorkshopPublicationCleanupItemV2 {
  const failure = decodePublicationFailureEvidence(
    decodePublicationFailure,
    row.failureEnvelope,
    row.failureHash,
  );
  return workshopPublicationCleanupItemSchemaV2.parse({
    cleanupBatchId: row.cleanupBatchId,
    ...issueOwners(row),
    state: row.state,
    plannedAt: row.plannedAt.toISOString(),
    overdueMilliseconds: Math.max(0, now.getTime() - row.plannedAt.getTime()),
    latestFailureAt: row.latestFailureAt?.toISOString() ?? null,
    failureSummary: failure?.data.safeMessage ?? null,
    scheduling: row.outboxId !== null,
  });
}

const queryUploadIssues = Effect.fn('administration.query-upload-issues')(function* (
  transaction: WorkshopDatabaseTransaction,
  environment: WorkshopDeploymentEnvironment,
  now: Date,
  query: ListWorkshopUploadCleanupQueryV1,
  uploadIntentId?: string,
) {
  const plannedAt = uploadPlannedAt();
  const rows = yield* awaitPort(transaction.select({
    uploadIntentId: workshopImageUploadIntents.uploadIntentId,
    state: workshopImageUploadIntents.state,
    plannedAt,
    ...issueOwnerColumns(),
    outboxId: workshopCleanupOutbox.outboxId,
  }).from(workshopImageUploadIntents).leftJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopImageUploadIntents.packageRecordId),
  ).leftJoin(
    workshopPublisherProfiles,
    eq(
      workshopPublisherProfiles.profileId,
      workshopImageUploadIntents.ownerProfileId,
    ),
  ).leftJoin(
    workshopCleanupOutbox,
    and(
      eq(workshopCleanupOutbox.topic, 'asset_expiry'),
      eq(
        workshopCleanupOutbox.aggregateId,
        workshopImageUploadIntents.uploadIntentId,
      ),
    ),
  ).where(and(
    uploadIssueConditions(environment, now),
    uploadIntentId
      ? eq(workshopImageUploadIntents.uploadIntentId, uploadIntentId)
      : undefined,
    query.cursor ? or(
      gt(plannedAt, new Date(query.cursor.plannedAt)),
      and(
        eq(plannedAt, new Date(query.cursor.plannedAt)),
        gt(workshopImageUploadIntents.uploadIntentId, query.cursor.uploadIntentId),
      ),
    ) : undefined,
  )).orderBy(
    asc(plannedAt),
    asc(workshopImageUploadIntents.uploadIntentId),
  ).limit(query.limit + 1));
  const page = rows.slice(0, query.limit).map((row) => projectUploadIssue(row, now));
  return workshopUploadCleanupReadModelSchemaV1.parse({
    items: page,
    nextCursor: rows.length > query.limit && page.length > 0 ? {
      plannedAt: page[page.length - 1]!.plannedAt,
      uploadIntentId: page[page.length - 1]!.uploadIntentId,
    } : null,
  });
});

const queryPrivateObjectIssues = Effect.fn('administration.query-private-object-issues')(function* (
  heldByReadyUpload: SQL,
  transaction: WorkshopDatabaseTransaction,
  environment: WorkshopDeploymentEnvironment,
  now: Date,
  query: ListWorkshopPrivateObjectCleanupQueryV1,
  privateObjectId?: string,
) {
  const plannedAt = privateObjectPlannedAt();
  const rows = yield* awaitPort(transaction.select({
    privateObjectId: workshopPrivateImageObjects.privateObjectId,
    state: workshopPrivateImageObjects.state,
    plannedAt,
    updatedAt: workshopPrivateImageObjects.updatedAt,
    failureCode: workshopPrivateImageObjects.deleteFailureCode,
    ...issueOwnerColumns(),
    outboxId: workshopCleanupOutbox.outboxId,
  }).from(workshopPrivateImageObjects).leftJoin(
    workshopImageUploadIntents,
    eq(
      workshopImageUploadIntents.uploadIntentId,
      workshopPrivateImageObjects.sourceUploadIntentId,
    ),
  ).leftJoin(
    workshopPackages,
    eq(workshopPackages.packageRecordId, workshopPrivateImageObjects.packageRecordId),
  ).leftJoin(
    workshopPublisherProfiles,
    eq(
      workshopPublisherProfiles.profileId,
      workshopPrivateImageObjects.ownerProfileId,
    ),
  ).leftJoin(
    workshopCleanupOutbox,
    and(
      eq(workshopCleanupOutbox.topic, 'asset_gc'),
      eq(
        workshopCleanupOutbox.aggregateId,
        workshopPrivateImageObjects.privateObjectId,
      ),
    ),
  ).where(and(
    privateObjectIssueConditions(environment, now, heldByReadyUpload),
    privateObjectId
      ? eq(workshopPrivateImageObjects.privateObjectId, privateObjectId)
      : undefined,
    query.cursor ? or(
      gt(plannedAt, new Date(query.cursor.plannedAt)),
      and(
        eq(plannedAt, new Date(query.cursor.plannedAt)),
        gt(workshopPrivateImageObjects.privateObjectId, query.cursor.privateObjectId),
      ),
    ) : undefined,
  )).orderBy(
    asc(plannedAt),
    asc(workshopPrivateImageObjects.privateObjectId),
  ).limit(query.limit + 1));
  const page = rows.slice(0, query.limit).map((row) => (
    projectPrivateObjectIssue(row, now)
  ));
  return workshopPrivateObjectCleanupReadModelSchemaV2.parse({
    items: page,
    nextCursor: rows.length > query.limit && page.length > 0 ? {
      plannedAt: page[page.length - 1]!.plannedAt,
      privateObjectId: page[page.length - 1]!.privateObjectId,
    } : null,
  });
});

const queryPublicationIssues = Effect.fn('administration.query-publication-issues')(function* (
  decodePublicationFailure: PublicationFailureDecoder,
  transaction: WorkshopDatabaseTransaction,
  environment: WorkshopDeploymentEnvironment,
  now: Date,
  query: ListWorkshopPublicationCleanupQueryV1,
  cleanupBatchId?: string,
) {
  const plannedAt = publicationPlannedAt();
  const rows = yield* awaitPort(transaction.select({
    cleanupBatchId: workshopBlobCleanupBatches.cleanupBatchId,
    state: workshopBlobCleanupBatches.status,
    plannedAt,
    latestFailureAt: workshopBlobCleanupBatches.finishedAt,
    failureEnvelope: workshopBlobCleanupBatches.failureEnvelope,
    failureHash: workshopBlobCleanupBatches.failureHash,
    ...issueOwnerColumns(),
    outboxId: workshopCleanupOutbox.outboxId,
  }).from(workshopBlobCleanupBatches).leftJoin(
    workshopPackages,
    eq(
      workshopPackages.packageRecordId,
      workshopBlobCleanupBatches.sourcePackageRecordId,
    ),
  ).leftJoin(
    workshopPublisherProfiles,
    eq(workshopPublisherProfiles.profileId, workshopPackages.ownerProfileId),
  ).leftJoin(
    workshopCleanupOutbox,
    and(
      eq(workshopCleanupOutbox.topic, 'publication_cleanup'),
      eq(
        workshopCleanupOutbox.aggregateId,
        workshopBlobCleanupBatches.cleanupBatchId,
      ),
    ),
  ).where(and(
    publicationIssueConditions(environment, now),
    cleanupBatchId
      ? eq(workshopBlobCleanupBatches.cleanupBatchId, cleanupBatchId)
      : undefined,
    query.cursor ? or(
      gt(plannedAt, new Date(query.cursor.plannedAt)),
      and(
        eq(plannedAt, new Date(query.cursor.plannedAt)),
        gt(workshopBlobCleanupBatches.cleanupBatchId, query.cursor.cleanupBatchId),
      ),
    ) : undefined,
  )).orderBy(
    asc(plannedAt),
    asc(workshopBlobCleanupBatches.cleanupBatchId),
  ).limit(query.limit + 1));
  const page = rows.slice(0, query.limit).map((row) => (
    projectPublicationIssue(decodePublicationFailure, row, now)
  ));
  return workshopPublicationCleanupReadModelSchemaV2.parse({
    items: page,
    nextCursor: rows.length > query.limit && page.length > 0 ? {
      plannedAt: page[page.length - 1]!.plannedAt,
      cleanupBatchId: page[page.length - 1]!.cleanupBatchId,
    } : null,
  });
});

function projectScriptReviewReportIssue(
  row: WorkshopScriptReviewReportCleanupOverduePackage,
  scheduling: boolean,
  now: Date,
): WorkshopScriptReviewReportCleanupItemV2 {
  return workshopScriptReviewReportCleanupItemSchemaV2.parse({
    packageRecordId: row.packageRecordId,
    work: null,
    publisher: null,
    state: 'pending',
    plannedAt: row.plannedAt.toISOString(),
    overdueMilliseconds: Math.max(0, now.getTime() - row.plannedAt.getTime()),
    latestFailureAt: row.latestFailureAt?.toISOString() ?? null,
    failureSummary: safeFailureCode(row.failureCode),
    pendingReportCount: row.pendingReportCount,
    scheduling,
  });
}

const readScheduledAggregates = Effect.fn('administration.read-scheduled-aggregates')(function* (
  transaction: WorkshopDatabaseTransaction,
  topic: WorkshopCleanupOutboxTopic,
  aggregateIds: readonly string[],
): Effect.fn.Return<ReadonlySet<string>, unknown> {
  if (aggregateIds.length === 0) return new Set();
  const rows = yield* awaitPort(transaction.select({
    aggregateId: workshopCleanupOutbox.aggregateId,
  }).from(workshopCleanupOutbox).where(and(
    eq(workshopCleanupOutbox.topic, topic),
    inArray(workshopCleanupOutbox.aggregateId, [...aggregateIds]),
  )));
  return new Set(rows.map((row) => row.aggregateId));
});

/**
 * The ledger has no environment column: each deployed environment keeps its
 * own database, and the deletion that filled it ran in that environment.
 */
const queryScriptReviewReportIssues = Effect.fn('administration.query-script-review-report-issues')(function* (
  readers: WorkshopScriptReviewReportCleanupCollaborators,
  transaction: WorkshopDatabaseTransaction,
  now: Date,
  query: ListWorkshopScriptReviewReportCleanupQueryV1,
  packageRecordId: string | null = null,
) {
  const rows = yield* awaitPort(readers.listOverdueScriptReviewReportCleanupPackages(transaction, {
    cutoff: overdueCutoff(now),
    cursor: query.cursor ? {
      plannedAt: new Date(query.cursor.plannedAt),
      packageRecordId: query.cursor.packageRecordId,
    } : null,
    limit: query.limit + 1,
    packageRecordId,
  }));
  const pageRows = rows.slice(0, query.limit);
  const scheduled = yield* readScheduledAggregates(
    transaction,
    'script_review_report_cleanup',
    pageRows.map((row) => row.packageRecordId),
  );
  const page = pageRows.map((row) => projectScriptReviewReportIssue(
    row,
    scheduled.has(row.packageRecordId),
    now,
  ));
  return workshopScriptReviewReportCleanupReadModelSchemaV2.parse({
    items: page,
    nextCursor: rows.length > query.limit && page.length > 0 ? {
      plannedAt: page[page.length - 1]!.plannedAt,
      packageRecordId: page[page.length - 1]!.packageRecordId,
    } : null,
  });
});

const singleIssue = { cursor: null, limit: 1 } as const;

export const readOldestOverdueUploadCleanupIssue = Effect.fn('administration.read-oldest-overdue-upload-cleanup-issue')(function* (
  transaction: WorkshopDatabaseTransaction,
  environment: WorkshopDeploymentEnvironment,
  now: Date,
): Effect.fn.Return<WorkshopUploadCleanupItemV1 | null, unknown> {
  return (yield* queryUploadIssues(transaction, environment, now, singleIssue)).items[0] ?? null;
});

export const readOldestOverduePrivateObjectCleanupIssue = Effect.fn('administration.read-oldest-overdue-private-object-cleanup-issue')(function* (
  privateObjectHeldByReadyUpload: WorkshopCleanupAdministrationCollaborators['privateObjectHeldByReadyUpload'],
  transaction: WorkshopDatabaseTransaction,
  environment: WorkshopDeploymentEnvironment,
  now: Date,
): Effect.fn.Return<WorkshopPrivateObjectCleanupItemV2 | null, unknown> {
  return (yield* queryPrivateObjectIssues(
    privateObjectHeldByReadyUpload(transaction),
    transaction,
    environment,
    now,
    singleIssue,
  )).items[0] ?? null;
});

export const readOldestOverduePublicationCleanupIssue = Effect.fn('administration.read-oldest-overdue-publication-cleanup-issue')(function* (
  decodePublicationFailure: PublicationFailureDecoder,
  transaction: WorkshopDatabaseTransaction,
  environment: WorkshopDeploymentEnvironment,
  now: Date,
): Effect.fn.Return<WorkshopPublicationCleanupItemV2 | null, unknown> {
  return (yield* queryPublicationIssues(
    decodePublicationFailure,
    transaction,
    environment,
    now,
    singleIssue,
  )).items[0] ?? null;
});

export const readOldestOverdueScriptReviewReportCleanupIssue = Effect.fn('administration.read-oldest-overdue-script-review-report-cleanup-issue')(function* (
  readers: WorkshopScriptReviewReportCleanupCollaborators,
  transaction: WorkshopDatabaseTransaction,
  now: Date,
): Effect.fn.Return<WorkshopScriptReviewReportCleanupItemV2 | null, unknown> {
  return (yield* queryScriptReviewReportIssues(readers, transaction, now, singleIssue)).items[0] ?? null;
});

/**
 * The stalled items across the four cleanup lanes, by the conditions their lists use, reading at
 * most `limit` from all of them together; the navigation rail shows the total beside Cleanup.
 */
export function countStalledCleanupIssues(
  readers: WorkshopStalledCleanupReaders,
  transaction: WorkshopDatabaseTransaction,
  environment: WorkshopDeploymentEnvironment,
  now: Date,
  limit: number,
): Promise<number> {
  return runPromise(Effect.gen(function* () {
    let count = (yield* awaitPort(transaction.select({ id: workshopImageUploadIntents.uploadIntentId })
      .from(workshopImageUploadIntents)
      .where(uploadIssueConditions(environment, now))
      .limit(limit))).length;
    if (count < limit) {
      count += (yield* awaitPort(transaction.select({ id: workshopPrivateImageObjects.privateObjectId })
        .from(workshopPrivateImageObjects)
        .leftJoin(
          workshopImageUploadIntents,
          eq(
            workshopImageUploadIntents.uploadIntentId,
            workshopPrivateImageObjects.sourceUploadIntentId,
          ),
        )
        .where(privateObjectIssueConditions(
          environment,
          now,
          readers.privateObjectHeldByReadyUpload(transaction),
        ))
        .limit(limit - count))).length;
    }
    if (count < limit) {
      count += (yield* awaitPort(transaction.select({ id: workshopBlobCleanupBatches.cleanupBatchId })
        .from(workshopBlobCleanupBatches)
        .where(publicationIssueConditions(environment, now))
        .limit(limit - count))).length;
    }
    if (count < limit) {
      count += (yield* awaitPort(readers.listOverdueScriptReviewReportCleanupPackages(transaction, {
        cutoff: overdueCutoff(now),
        cursor: null,
        limit: limit - count,
        packageRecordId: null,
      }))).length;
    }
    return Math.min(count, limit);
  }));
}

type AuditExpectation = Readonly<
  | { kind: 'upload'; resourceId: string }
  | { kind: 'private-object'; resourceId: string }
  | { kind: 'publication'; resourceId: string }
  | { kind: 'script-review-report'; resourceId: string }
>;

function eventTypeFor(expectation: AuditExpectation): string {
  switch (expectation.kind) {
    case 'upload': return WORKSHOP_UPLOAD_EXPIRY_REPROCESS_EVENT_TYPE;
    case 'private-object': return WORKSHOP_PRIVATE_OBJECT_GC_REPROCESS_EVENT_TYPE;
    case 'publication': return WORKSHOP_PUBLICATION_CLEANUP_REPROCESS_EVENT_TYPE;
    case 'script-review-report': return WORKSHOP_SCRIPT_REVIEW_REPORT_CLEANUP_REPROCESS_EVENT_TYPE;
  }
}

function decodeAuditOutboxId(
  expectation: AuditExpectation,
  detailsEnvelope: unknown,
  clientRequestId: string,
): string | null {
  switch (expectation.kind) {
    case 'upload': {
      const decoded = uploadExpiryReprocessAuditCodec.safeDecode(detailsEnvelope);
      return decoded.success
        && decoded.data.data.clientRequestId === clientRequestId
        && decoded.data.data.uploadIntentId === expectation.resourceId
        ? decoded.data.data.outboxId
        : null;
    }
    case 'private-object': {
      const decoded = privateObjectGcReprocessAuditCodec.safeDecode(detailsEnvelope);
      return decoded.success
        && decoded.data.data.clientRequestId === clientRequestId
        && decoded.data.data.privateObjectId === expectation.resourceId
        ? decoded.data.data.outboxId
        : null;
    }
    case 'publication': {
      const decoded = publicationCleanupReprocessAuditCodec.safeDecode(detailsEnvelope);
      return decoded.success
        && decoded.data.data.clientRequestId === clientRequestId
        && decoded.data.data.cleanupBatchId === expectation.resourceId
        ? decoded.data.data.outboxId
        : null;
    }
    case 'script-review-report': {
      const decoded = scriptReviewReportCleanupReprocessAuditCodec.safeDecode(detailsEnvelope);
      return decoded.success
        && decoded.data.data.clientRequestId === clientRequestId
        && decoded.data.data.packageRecordId === expectation.resourceId
        ? decoded.data.data.outboxId
        : null;
    }
  }
}

const readAuditReplay = Effect.fn('administration.read-audit-replay')(function* (
  transaction: WorkshopDatabaseTransaction,
  clientRequestId: string,
  actorProfileId: string,
  expectation: AuditExpectation,
  lock: boolean,
): Effect.fn.Return<string | null, unknown> {
  const query = transaction.select({
    eventType: workshopSecurityAuditEvents.eventType,
    actorProfileId: workshopSecurityAuditEvents.actorProfileId,
    detailsEnvelope: workshopSecurityAuditEvents.detailsEnvelope,
  }).from(workshopSecurityAuditEvents).where(eq(
    workshopSecurityAuditEvents.eventId,
    clientRequestId,
  )).limit(1);
  const rows = lock ? (yield* awaitPort(query.for('update'))) : (yield* awaitPort(query));
  const event = rows[0];
  if (!event) return null;
  const outboxId = decodeAuditOutboxId(
    expectation,
    event.detailsEnvelope,
    clientRequestId,
  );
  if (
    event.eventType !== eventTypeFor(expectation)
    || event.actorProfileId !== actorProfileId
    || outboxId === null
  ) throw mutationIdConflict();
  return outboxId;
});

const lockMutationIdentity = Effect.fn('administration.lock-mutation-identity')(function* (
  transaction: WorkshopDatabaseTransaction,
  clientRequestId: string,
): Effect.fn.Return<void, unknown> {
  yield* awaitPort(transaction.execute(sql`
    select pg_advisory_xact_lock(hashtextextended(${clientRequestId}, 0))
  `));
});

const readPendingOutbox = Effect.fn('administration.read-pending-outbox')(function* (
  transaction: WorkshopDatabaseTransaction,
  topic: WorkshopCleanupOutboxTopic,
  aggregateId: string,
) {
  const [row] = yield* awaitPort(transaction.select().from(workshopCleanupOutbox).where(and(
    eq(workshopCleanupOutbox.topic, topic),
    eq(workshopCleanupOutbox.aggregateId, aggregateId),
  )).limit(1).for('update'));
  if (!row) return null;
  try {
    decodeWorkshopCleanupOutboxPayload(row);
  } catch (cause) {
    throw integrityFailure('Workshop cleanup Outbox evidence is invalid', cause);
  }
  return row;
});

const insertAudit = Effect.fn('administration.insert-audit')(function* (
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    actorProfileId: string;
    subjectProfileId: string | null;
    clientRequestId: string;
    eventType: string;
    detailsEnvelope: unknown;
    occurredAt: Date;
  }>,
): Effect.fn.Return<void, unknown> {
  yield* awaitPort(transaction.insert(workshopSecurityAuditEvents).values({
    eventId: input.clientRequestId,
    eventType: input.eventType,
    actorProfileId: input.actorProfileId,
    subjectProfileId: input.subjectProfileId,
    detailsEnvelope: input.detailsEnvelope,
    occurredAt: input.occurredAt,
  }));
});

type ReprocessTarget<Resource, View> = Readonly<{
  expectation: AuditExpectation;
  topic: WorkshopCleanupOutboxTopic;
  /** Locks the resource row in the record's environment. */
  lockResource: Effect.Effect<Resource | undefined, unknown>;
  /** Reads the audit subject without locks, to order its Profile lock before the resource. */
  readSubjectProfileHint: Effect.Effect<string | null, unknown>;
  isCompleted: (resource: Resource) => boolean;
  prepareSchedule?: (resource: Resource) => Effect.Effect<void, unknown>;
  readView: Effect.Effect<View | undefined, unknown>;
  schedule: (outboxId: string) => Promise<Readonly<{ outboxId: string; created: boolean }>>;
  readSubjectProfileId: (resource: Resource) => Effect.Effect<string | null, unknown>;
  encodeAudit: (outboxId: string) => unknown;
}>;

function reprocessResult<View>(
  result: 'completed' | 'already_scheduled' | 'reprocessing_scheduled',
  view: View | null,
  createdOutboxId: string | null = null,
) {
  return Object.freeze({
    data: Object.freeze({ result, view }),
    createdOutboxId,
  });
}

function reprocessCleanup<Resource, View>(
  transaction: WorkshopDatabaseTransaction,
  record: WorkshopCleanupReprocessRecord,
  target: ReprocessTarget<Resource, View>,
) {
  const readReplay = (lock: boolean) => readAuditReplay(
    transaction,
    record.clientRequestId,
    record.actor.profileId,
    target.expectation,
    lock,
  );
  return Effect.gen(function* () {
    if (yield* readReplay(false)) {
      return reprocessResult('reprocessing_scheduled', (yield* target.readView) ?? null);
    }
    // The audit's foreign key needs the subject's Profile, and the owner's own
    // mutations lock that Profile before this resource, so it must be locked first.
    const subjectProfileId = yield* target.readSubjectProfileHint;
    const locked = yield* lockWorkshopActorWithProfile(
      transaction,
      record.actor,
      subjectProfileId,
    );
    if (!locked) return yield* Effect.fail(stateConflict());
    requireWorkshopCapability(locked.actor, 'manage_cleanup');
    const resource = yield* target.lockResource;
    if (!resource) return yield* Effect.fail(notFound());
    if ((yield* target.readSubjectProfileId(resource)) !== subjectProfileId) {
      return yield* Effect.fail(stateConflict());
    }
    yield* lockMutationIdentity(transaction, record.clientRequestId);
    if (yield* readReplay(true)) {
      return reprocessResult('reprocessing_scheduled', (yield* target.readView) ?? null);
    }
    if (target.isCompleted(resource)) return reprocessResult<View>('completed', null);
    if (target.prepareSchedule) yield* target.prepareSchedule(resource);
    if (yield* readPendingOutbox(transaction, target.topic, target.expectation.resourceId)) {
      return reprocessResult('already_scheduled', (yield* target.readView) ?? null);
    }
    const viewBefore = yield* target.readView;
    if (!viewBefore) return yield* Effect.fail(stateConflict());
    const scheduled = yield* portStep(() => target.schedule(record.outboxId));
    if (!scheduled.created) return reprocessResult('already_scheduled', viewBefore);
    yield* insertAudit(transaction, {
      actorProfileId: record.actor.profileId,
      subjectProfileId,
      clientRequestId: record.clientRequestId,
      eventType: eventTypeFor(target.expectation),
      detailsEnvelope: target.encodeAudit(scheduled.outboxId),
      occurredAt: record.now,
    });
    return reprocessResult(
      'reprocessing_scheduled',
      (yield* target.readView) ?? viewBefore,
      scheduled.outboxId,
    );
  });
}

export function createDrizzleCleanupAdministrationPersistence(
  collaborators: WorkshopCleanupAdministrationCollaborators
    & WorkshopScriptReviewReportCleanupCollaborators,
): WorkshopCleanupAdministrationPersistence<WorkshopDatabaseTransaction> {
  const {
    transitionPrivateImageToPendingDelete,
    privateObjectHeldByReadyUpload,
    decodePublicationFailure,
    lockScriptReviewReportCleanupPackage,
  } = collaborators;
  return Object.freeze({
    listUploadCleanup: promiseFunction(queryUploadIssues),
    listPrivateObjectCleanup: (transaction, environment, now, query) => runPromise(queryPrivateObjectIssues(
      privateObjectHeldByReadyUpload(transaction),
      transaction,
      environment,
      now,
      query,
    )),
    listPublicationCleanup: (transaction, environment, now, query) => runPromise(queryPublicationIssues(
      decodePublicationFailure,
      transaction,
      environment,
      now,
      query,
    )),
    listScriptReviewReportCleanup: (transaction, _environment, now, query) => runPromise(
      queryScriptReviewReportIssues(collaborators, transaction, now, query),
    ),

    reprocessUploadCleanup(transaction, uploadIntentId, record) {
      return runPromise(reprocessCleanup(transaction, record, {
        expectation: { kind: 'upload', resourceId: uploadIntentId },
        topic: 'asset_expiry',
        lockResource: Effect.gen(function* () {
          const [intent] = yield* awaitPort(transaction.select({
            ownerProfileId: workshopImageUploadIntents.ownerProfileId,
            state: workshopImageUploadIntents.state,
          }).from(workshopImageUploadIntents).where(and(
            eq(workshopImageUploadIntents.uploadIntentId, uploadIntentId),
            eq(workshopImageUploadIntents.environment, record.environment),
          )).limit(1).for('update'));
          return intent;
        }),
        readSubjectProfileHint: Effect.map(awaitPort(transaction.select({
          ownerProfileId: workshopImageUploadIntents.ownerProfileId,
        }).from(workshopImageUploadIntents).where(and(
          eq(workshopImageUploadIntents.uploadIntentId, uploadIntentId),
          eq(workshopImageUploadIntents.environment, record.environment),
        )).limit(1)), ([intent]) => intent?.ownerProfileId ?? null),
        isCompleted: (intent) => (
          intent.state === 'attached'
          || intent.state === 'failed'
          || intent.state === 'expired'
        ),
        readView: Effect.map(queryUploadIssues(
          transaction,
          record.environment,
          record.now,
          singleIssue,
          uploadIntentId,
        ), ({ items }) => items.map((item): WorkshopUploadCleanupReprocessViewV1 => (
          reprocessView(item, UPLOAD_REPROCESS_TITLE)
        ))[0]),
        schedule: (outboxId) => scheduleAssetExpiryCleanup(transaction, {
          outboxId,
          uploadIntentId,
          availableAt: record.now,
        }),
        readSubjectProfileId: (intent) => Effect.succeed(intent.ownerProfileId),
        encodeAudit: (outboxId) => uploadExpiryReprocessAuditCodec.encode({
          clientRequestId: record.clientRequestId,
          uploadIntentId,
          outboxId,
        }),
      }));
    },

    reprocessPrivateObjectCleanup(transaction, privateObjectId, record) {
      return runPromise(reprocessCleanup(transaction, record, {
        expectation: { kind: 'private-object', resourceId: privateObjectId },
        topic: 'asset_gc',
        lockResource: Effect.gen(function* () {
          const [object] = yield* awaitPort(transaction.select({
            ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
            state: workshopPrivateImageObjects.state,
            referenceCount: workshopPrivateImageObjects.referenceCount,
            unreferencedAt: workshopPrivateImageObjects.unreferencedAt,
          }).from(workshopPrivateImageObjects).where(and(
            eq(workshopPrivateImageObjects.privateObjectId, privateObjectId),
            eq(workshopPrivateImageObjects.environment, record.environment),
          )).limit(1).for('update'));
          return object;
        }),
        readSubjectProfileHint: Effect.map(awaitPort(transaction.select({
          ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
        }).from(workshopPrivateImageObjects).where(and(
          eq(workshopPrivateImageObjects.privateObjectId, privateObjectId),
          eq(workshopPrivateImageObjects.environment, record.environment),
        )).limit(1)), ([object]) => object?.ownerProfileId ?? null),
        isCompleted: (object) => (
          object.state === 'deleted'
          || (object.state === 'active' && object.referenceCount > 0)
        ),
        prepareSchedule: (object) => Effect.gen(function* () {
          if (
            object.state === 'active'
            && object.referenceCount === 0
            && object.unreferencedAt !== null
            && !(yield* portStep(() => transitionPrivateImageToPendingDelete(
              transaction,
              privateObjectId,
              record.now,
            )))
          ) {
            return yield* Effect.fail(stateConflict());
          }
        }),
        readView: Effect.map(queryPrivateObjectIssues(
          privateObjectHeldByReadyUpload(transaction),
          transaction,
          record.environment,
          record.now,
          singleIssue,
          privateObjectId,
        ), ({ items }) => items.map((item): WorkshopPrivateObjectCleanupReprocessViewV2 => (
          reprocessView(item, PRIVATE_OBJECT_REPROCESS_TITLE)
        ))[0]),
        schedule: (outboxId) => scheduleAssetGcCleanup(transaction, {
          outboxId,
          privateObjectId,
          availableAt: record.now,
        }),
        readSubjectProfileId: (object) => Effect.succeed(object.ownerProfileId),
        encodeAudit: (outboxId) => privateObjectGcReprocessAuditCodec.encode({
          clientRequestId: record.clientRequestId,
          privateObjectId,
          outboxId,
        }),
      }));
    },

    reprocessPublicationCleanup(transaction, cleanupBatchId, record) {
      return runPromise(reprocessCleanup(transaction, record, {
        expectation: { kind: 'publication', resourceId: cleanupBatchId },
        topic: 'publication_cleanup',
        lockResource: Effect.gen(function* () {
          const [batch] = yield* awaitPort(transaction.select({
            sourcePackageRecordId: workshopBlobCleanupBatches.sourcePackageRecordId,
            status: workshopBlobCleanupBatches.status,
            failureEnvelope: workshopBlobCleanupBatches.failureEnvelope,
            failureHash: workshopBlobCleanupBatches.failureHash,
          }).from(workshopBlobCleanupBatches).where(and(
            eq(workshopBlobCleanupBatches.cleanupBatchId, cleanupBatchId),
            eq(workshopBlobCleanupBatches.environment, record.environment),
          )).limit(1).for('update'));
          if (batch) {
            decodePublicationFailureEvidence(
              decodePublicationFailure,
              batch.failureEnvelope,
              batch.failureHash,
            );
          }
          return batch;
        }),
        readSubjectProfileHint: Effect.map(awaitPort(transaction.select({
          ownerProfileId: workshopPackages.ownerProfileId,
        }).from(workshopBlobCleanupBatches).innerJoin(workshopPackages, eq(
          workshopPackages.packageRecordId,
          workshopBlobCleanupBatches.sourcePackageRecordId,
        )).where(and(
          eq(workshopBlobCleanupBatches.cleanupBatchId, cleanupBatchId),
          eq(workshopBlobCleanupBatches.environment, record.environment),
        )).limit(1)), ([source]) => source?.ownerProfileId ?? null),
        isCompleted: (batch) => batch.status === 'succeeded',
        readView: Effect.map(queryPublicationIssues(
          decodePublicationFailure,
          transaction,
          record.environment,
          record.now,
          singleIssue,
          cleanupBatchId,
        ), ({ items }) => items.map((item): WorkshopPublicationCleanupReprocessViewV2 => (
          reprocessView(item, PUBLICATION_REPROCESS_TITLE)
        ))[0]),
        schedule: (outboxId) => schedulePublicationCleanup(transaction, {
          outboxId,
          cleanupBatchId,
          availableAt: record.now,
        }),
        readSubjectProfileId: (batch) => Effect.map(awaitPort(transaction.select({
          ownerProfileId: workshopPackages.ownerProfileId,
        }).from(workshopPackages).where(eq(
          workshopPackages.packageRecordId,
          batch.sourcePackageRecordId,
        )).limit(1)), ([sourcePackage]) => sourcePackage?.ownerProfileId ?? null),
        encodeAudit: (outboxId) => publicationCleanupReprocessAuditCodec.encode({
          clientRequestId: record.clientRequestId,
          cleanupBatchId,
          outboxId,
        }),
      }));
    },

    reprocessScriptReviewReportCleanup(transaction, packageRecordId, record) {
      return runPromise(reprocessCleanup(transaction, record, {
        expectation: { kind: 'script-review-report', resourceId: packageRecordId },
        topic: 'script_review_report_cleanup',
        lockResource: Effect.gen(function* () {
          return (yield* portStep(() => lockScriptReviewReportCleanupPackage(transaction, packageRecordId)))
            ?? undefined;
        }),
        readSubjectProfileHint: Effect.succeed(null),
        // Settled rows are deleted or blocked for good; recovery only wakes pending ones.
        isCompleted: (reports) => reports.pendingReportCount === 0,
        readView: Effect.map(queryScriptReviewReportIssues(
          collaborators,
          transaction,
          record.now,
          singleIssue,
          packageRecordId,
        ), ({ items }) => items.map((item): WorkshopScriptReviewReportCleanupReprocessViewV2 => (
          reprocessView(item, SCRIPT_REVIEW_REPORT_REPROCESS_TITLE)
        ))[0]),
        schedule: (outboxId) => scheduleScriptReviewReportCleanup(transaction, {
          outboxId,
          packageRecordId,
          availableAt: record.now,
        }),
        // The package and its owner left with the deletion, so no subject is provable.
        readSubjectProfileId: () => Effect.succeed(null),
        encodeAudit: (outboxId) => scriptReviewReportCleanupReprocessAuditCodec.encode({
          clientRequestId: record.clientRequestId,
          packageRecordId,
          outboxId,
        }),
      }));
    },
  });
}
