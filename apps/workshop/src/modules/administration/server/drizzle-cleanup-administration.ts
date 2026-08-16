import 'server-only';

import {
  and,
  asc,
  eq,
  exists,
  gt,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';

import {
  WORKSHOP_PRIVATE_OBJECT_GC_REPROCESS_EVENT_TYPE,
  WORKSHOP_PUBLICATION_CLEANUP_REPROCESS_EVENT_TYPE,
  WORKSHOP_UPLOAD_EXPIRY_REPROCESS_EVENT_TYPE,
  WorkshopCleanupAdministrationError,
  privateObjectGcReprocessAuditCodec,
  publicationCleanupReprocessAuditCodec,
  uploadExpiryReprocessAuditCodec,
  workshopPrivateObjectCleanupItemSchemaV1,
  workshopPrivateObjectCleanupReadModelSchemaV1,
  workshopPublicationCleanupItemSchemaV1,
  workshopPublicationCleanupReadModelSchemaV1,
  workshopUploadCleanupItemSchemaV1,
  workshopUploadCleanupReadModelSchemaV1,
  type ListWorkshopPrivateObjectCleanupQueryV1,
  type ListWorkshopPublicationCleanupQueryV1,
  type ListWorkshopUploadCleanupQueryV1,
  type WorkshopPrivateObjectCleanupItemV1,
  type WorkshopPublicationCleanupItemV1,
  type WorkshopUploadCleanupItemV1,
} from '@/modules/administration/domain';
import {
  decodeWorkshopCleanupOutboxPayload,
  scheduleAssetExpiryCleanup,
  scheduleAssetGcCleanup,
  schedulePublicationCleanup,
} from '@/modules/cleanup/server';
import { decodePersistedPublicationFailure } from '@/modules/publication/server/canonical';
import type { WorkshopDatabaseTransaction } from '@/platform/database/server/client';
import {
  workshopBlobCleanupBatches,
  workshopBlobCleanupItems,
  workshopCleanupOutbox,
  workshopImageUploadIntents,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopPublisherProfiles,
  workshopSecurityAuditEvents,
} from '@/platform/database/schema';

import type {
  WorkshopCleanupAdministrationEnvironment,
  WorkshopCleanupAdministrationPersistence,
} from './cleanup-administration-persistence';

const RECONCILIATION_WINDOW_MS = 2 * 60 * 60 * 1_000;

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

function integrityFailure(message: string): WorkshopCleanupAdministrationError {
  return new WorkshopCleanupAdministrationError(
    'CLEANUP_DATA_INTEGRITY_FAILED',
    message,
  );
}

function overdueCutoff(now: Date): Date {
  return new Date(now.getTime() - RECONCILIATION_WINDOW_MS);
}

function safeFailureCode(value: string | null): string | null {
  return value !== null && /^[A-Z][A-Z0-9_]{0,63}$/u.test(value) ? value : null;
}

function uploadPlannedAt() {
  return sql<Date>`date_trunc('milliseconds', case
    when ${workshopImageUploadIntents.state} in ('reserved', 'uploaded', 'processing')
      then ${workshopImageUploadIntents.expiresAt}
    when ${workshopImageUploadIntents.state} = 'ready'
      and ${workshopImageUploadIntents.rawReconciledAt} is null
      then least(
        ${workshopImageUploadIntents.expiresAt},
        coalesce(
          ${workshopImageUploadIntents.cleanupNextAttemptAt},
          ${workshopImageUploadIntents.expiresAt}
        )
      )
    when ${workshopImageUploadIntents.state} = 'ready'
      then ${workshopImageUploadIntents.expiresAt}
    else ${workshopImageUploadIntents.cleanupNextAttemptAt}
  end)`.mapWith(workshopImageUploadIntents.expiresAt);
}

function privateObjectPlannedAt() {
  return sql<Date>`date_trunc('milliseconds', case
    when ${workshopPrivateImageObjects.state} = 'active'
      then ${workshopPrivateImageObjects.unreferencedAt} + interval '24 hours'
    when ${workshopPrivateImageObjects.state} = 'abandoning'
      then greatest(
        ${workshopPrivateImageObjects.pendingDeleteAt} + interval '3 minutes',
        ${workshopPrivateImageObjects.deleteNextAttemptAt}
      )
    else ${workshopPrivateImageObjects.deleteNextAttemptAt}
  end)`.mapWith(workshopPrivateImageObjects.updatedAt);
}

function failedPublicationItemDueAt() {
  return sql<Date>`(
    select min(case
      when ${workshopBlobCleanupItems.status} in ('pending', 'deleting')
        then ${workshopBlobCleanupItems.updatedAt}
      else ${workshopBlobCleanupItems.nextAttemptAt}
    end)
    from ${workshopBlobCleanupItems}
    where ${workshopBlobCleanupItems.cleanupBatchId}
      = ${workshopBlobCleanupBatches.cleanupBatchId}
      and (
        ${workshopBlobCleanupItems.status} in ('pending', 'deleting')
        or (${workshopBlobCleanupItems.status} = 'failed'
          and ${workshopBlobCleanupItems.nextAttemptAt} is not null)
      )
  )`.mapWith(workshopBlobCleanupItems.updatedAt);
}

function publicationPlannedAt() {
  const failedItemDueAt = failedPublicationItemDueAt();
  return sql<Date>`date_trunc('milliseconds', case
    when ${workshopBlobCleanupBatches.status} = 'waiting_for_workflows'
      then ${workshopBlobCleanupBatches.updatedAt} + interval '2 hours'
    when ${workshopBlobCleanupBatches.status} = 'pending'
      then ${workshopBlobCleanupBatches.updatedAt}
    when ${workshopBlobCleanupBatches.status} = 'running'
      then ${workshopBlobCleanupBatches.updatedAt} + interval '5 minutes'
    else greatest(
      ${workshopBlobCleanupBatches.updatedAt} + interval '1 minute',
      coalesce(
        ${failedItemDueAt},
        ${workshopBlobCleanupBatches.updatedAt} + interval '1 minute'
      )
    )
  end)`.mapWith(workshopBlobCleanupBatches.updatedAt);
}

function uploadIssueConditions(
  environment: WorkshopCleanupAdministrationEnvironment,
  now: Date,
) {
  const cutoff = overdueCutoff(now);
  return and(
    eq(workshopImageUploadIntents.environment, environment),
    isNull(workshopImageUploadIntents.rawReconciledAt),
    or(
      and(
        lte(workshopImageUploadIntents.expiresAt, cutoff),
        or(
          inArray(workshopImageUploadIntents.state, ['reserved', 'uploaded', 'ready']),
          and(
            eq(workshopImageUploadIntents.state, 'processing'),
            or(
              isNull(workshopImageUploadIntents.leaseExpiresAt),
              lte(workshopImageUploadIntents.leaseExpiresAt, now),
            ),
          ),
        ),
      ),
      and(
        inArray(workshopImageUploadIntents.state, [
          'ready',
          'attached',
          'failed',
          'expired',
        ]),
        lte(workshopImageUploadIntents.cleanupNextAttemptAt, cutoff),
        or(
          isNull(workshopImageUploadIntents.cleanupLeaseExpiresAt),
          lte(workshopImageUploadIntents.cleanupLeaseExpiresAt, now),
        ),
      ),
    ),
  );
}

function privateObjectIssueConditions(
  environment: WorkshopCleanupAdministrationEnvironment,
  now: Date,
) {
  const cutoff = overdueCutoff(now);
  const plannedAt = privateObjectPlannedAt();
  return and(
    eq(workshopPrivateImageObjects.environment, environment),
    eq(workshopPrivateImageObjects.referenceCount, 0),
    lte(plannedAt, cutoff),
    or(
      isNull(workshopPrivateImageObjects.deleteLeaseExpiresAt),
      lte(workshopPrivateImageObjects.deleteLeaseExpiresAt, now),
    ),
    or(
      and(
        eq(workshopPrivateImageObjects.state, 'active'),
        isNull(workshopPrivateImageObjects.deletedAt),
        sql`${workshopPrivateImageObjects.unreferencedAt} is not null`,
        sql`${workshopPrivateImageObjects.quotaReleasedAt} is not null`,
      ),
      and(
        inArray(workshopPrivateImageObjects.state, ['pending_delete', 'abandoning']),
        sql`${workshopPrivateImageObjects.deleteNextAttemptAt} is not null`,
      ),
      and(
        eq(workshopPrivateImageObjects.state, 'abandoned'),
        isNull(workshopPrivateImageObjects.reconciledAt),
        sql`${workshopPrivateImageObjects.deleteNextAttemptAt} is not null`,
      ),
    ),
  );
}

function publicationIssueConditions(
  transaction: WorkshopDatabaseTransaction,
  environment: WorkshopCleanupAdministrationEnvironment,
  now: Date,
) {
  const dueFailedItem = exists(
    transaction.select({ value: sql`1` }).from(workshopBlobCleanupItems).where(and(
      eq(
        workshopBlobCleanupItems.cleanupBatchId,
        workshopBlobCleanupBatches.cleanupBatchId,
      ),
      or(
        inArray(workshopBlobCleanupItems.status, ['pending', 'deleting']),
        and(
          eq(workshopBlobCleanupItems.status, 'failed'),
          sql`${workshopBlobCleanupItems.nextAttemptAt} is not null`,
        ),
      ),
    )),
  );
  return and(
    eq(workshopBlobCleanupBatches.environment, environment),
    lte(publicationPlannedAt(), overdueCutoff(now)),
    or(
      inArray(workshopBlobCleanupBatches.status, [
        'waiting_for_workflows',
        'pending',
        'running',
      ]),
      and(
        eq(workshopBlobCleanupBatches.status, 'failed'),
        sql`${workshopBlobCleanupBatches.failureEnvelope}
          #>> '{data,retryable}' = 'true'`,
        dueFailedItem,
      ),
    ),
  );
}

type UploadIssueRow = Readonly<{
  uploadIntentId: string;
  purpose: string;
  state: string;
  plannedAt: Date;
  updatedAt: Date;
  attemptCount: number;
  failureCode: string | null;
  packageId: string | null;
  publisherLabel: string | null;
  outboxId: string | null;
}>;

function projectUploadIssue(row: UploadIssueRow, now: Date): WorkshopUploadCleanupItemV1 {
  const purpose = row.purpose === 'cover' ? '封面' : '资源';
  return workshopUploadCleanupItemSchemaV1.parse({
    uploadIntentId: row.uploadIntentId,
    title: row.packageId ? `${row.packageId} 的${purpose}上传` : `未关联内容包的${purpose}上传`,
    packageLabel: row.packageId,
    publisherLabel: row.publisherLabel,
    state: row.state,
    plannedAt: row.plannedAt.toISOString(),
    overdueMilliseconds: Math.max(0, now.getTime() - row.plannedAt.getTime()),
    latestAttemptAt: row.attemptCount > 0 ? row.updatedAt.toISOString() : null,
    attemptCount: row.attemptCount,
    failureSummary: safeFailureCode(row.failureCode),
    scheduling: row.outboxId !== null,
  });
}

type PrivateObjectIssueRow = Readonly<{
  privateObjectId: string;
  state: string;
  plannedAt: Date;
  updatedAt: Date;
  attemptCount: number;
  failureCode: string | null;
  packageId: string | null;
  publisherLabel: string | null;
  outboxId: string | null;
}>;

function projectPrivateObjectIssue(
  row: PrivateObjectIssueRow,
  now: Date,
): WorkshopPrivateObjectCleanupItemV1 {
  return workshopPrivateObjectCleanupItemSchemaV1.parse({
    privateObjectId: row.privateObjectId,
    title: row.packageId ? `${row.packageId} 的私有资源` : '未关联内容包的私有资源',
    packageLabel: row.packageId,
    publisherLabel: row.publisherLabel,
    state: row.state,
    plannedAt: row.plannedAt.toISOString(),
    overdueMilliseconds: Math.max(0, now.getTime() - row.plannedAt.getTime()),
    latestAttemptAt: row.attemptCount > 0 ? row.updatedAt.toISOString() : null,
    attemptCount: row.attemptCount,
    failureSummary: safeFailureCode(row.failureCode),
    scheduling: row.outboxId !== null,
  });
}

type PublicationIssueRow = Readonly<{
  cleanupBatchId: string;
  state: string;
  plannedAt: Date;
  latestAttemptAt: Date | null;
  attemptCount: number;
  failureEnvelope: unknown | null;
  failureHash: string | null;
  packageId: string | null;
  publisherLabel: string | null;
  outboxId: string | null;
}>;

function decodePublicationFailureEvidence(
  envelope: unknown | null,
  expectedHash: string | null,
) {
  if ((envelope === null) !== (expectedHash === null)) {
    throw integrityFailure('Publication cleanup failure identity is incomplete');
  }
  if (envelope === null) return null;
  try {
    return decodePersistedPublicationFailure(envelope, expectedHash!);
  } catch {
    throw integrityFailure('Publication cleanup failure evidence is invalid');
  }
}

function projectPublicationIssue(
  row: PublicationIssueRow,
  now: Date,
): WorkshopPublicationCleanupItemV1 {
  const failure = decodePublicationFailureEvidence(
    row.failureEnvelope,
    row.failureHash,
  );
  return workshopPublicationCleanupItemSchemaV1.parse({
    cleanupBatchId: row.cleanupBatchId,
    title: row.packageId ? `${row.packageId} 的发布资源` : '已移除内容包的发布资源',
    packageLabel: row.packageId,
    publisherLabel: row.publisherLabel,
    state: row.state,
    plannedAt: row.plannedAt.toISOString(),
    overdueMilliseconds: Math.max(0, now.getTime() - row.plannedAt.getTime()),
    latestAttemptAt: row.latestAttemptAt?.toISOString() ?? null,
    attemptCount: row.attemptCount,
    failureSummary: failure?.data.safeMessage ?? null,
    scheduling: row.outboxId !== null,
  });
}

async function queryUploadIssues(
  transaction: WorkshopDatabaseTransaction,
  environment: WorkshopCleanupAdministrationEnvironment,
  now: Date,
  query: ListWorkshopUploadCleanupQueryV1,
  uploadIntentId?: string,
) {
  const plannedAt = uploadPlannedAt();
  const rows = await transaction.select({
    uploadIntentId: workshopImageUploadIntents.uploadIntentId,
    purpose: workshopImageUploadIntents.purpose,
    state: workshopImageUploadIntents.state,
    plannedAt,
    updatedAt: workshopImageUploadIntents.updatedAt,
    attemptCount: workshopImageUploadIntents.cleanupAttemptCount,
    failureCode: workshopImageUploadIntents.cleanupFailureCode,
    packageId: workshopPackages.packageId,
    publisherLabel: workshopPublisherProfiles.publicDisplayName,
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
  ).limit(query.limit + 1);
  const page = rows.slice(0, query.limit).map((row) => projectUploadIssue(row, now));
  return workshopUploadCleanupReadModelSchemaV1.parse({
    items: page,
    nextCursor: rows.length > query.limit && page.length > 0 ? {
      plannedAt: page[page.length - 1]!.plannedAt,
      uploadIntentId: page[page.length - 1]!.uploadIntentId,
    } : null,
  });
}

async function queryPrivateObjectIssues(
  transaction: WorkshopDatabaseTransaction,
  environment: WorkshopCleanupAdministrationEnvironment,
  now: Date,
  query: ListWorkshopPrivateObjectCleanupQueryV1,
  privateObjectId?: string,
) {
  const plannedAt = privateObjectPlannedAt();
  const rows = await transaction.select({
    privateObjectId: workshopPrivateImageObjects.privateObjectId,
    state: workshopPrivateImageObjects.state,
    plannedAt,
    updatedAt: workshopPrivateImageObjects.updatedAt,
    attemptCount: workshopPrivateImageObjects.deleteAttemptCount,
    failureCode: workshopPrivateImageObjects.deleteFailureCode,
    packageId: workshopPackages.packageId,
    publisherLabel: workshopPublisherProfiles.publicDisplayName,
    outboxId: workshopCleanupOutbox.outboxId,
  }).from(workshopPrivateImageObjects).leftJoin(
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
    privateObjectIssueConditions(environment, now),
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
  ).limit(query.limit + 1);
  const page = rows.slice(0, query.limit).map((row) => (
    projectPrivateObjectIssue(row, now)
  ));
  return workshopPrivateObjectCleanupReadModelSchemaV1.parse({
    items: page,
    nextCursor: rows.length > query.limit && page.length > 0 ? {
      plannedAt: page[page.length - 1]!.plannedAt,
      privateObjectId: page[page.length - 1]!.privateObjectId,
    } : null,
  });
}

async function queryPublicationIssues(
  transaction: WorkshopDatabaseTransaction,
  environment: WorkshopCleanupAdministrationEnvironment,
  now: Date,
  query: ListWorkshopPublicationCleanupQueryV1,
  cleanupBatchId?: string,
) {
  const plannedAt = publicationPlannedAt();
  const rows = await transaction.select({
    cleanupBatchId: workshopBlobCleanupBatches.cleanupBatchId,
    state: workshopBlobCleanupBatches.status,
    plannedAt,
    latestAttemptAt: sql<Date | null>`case
      when ${workshopBlobCleanupBatches.startedAt} is null then null
      else ${workshopBlobCleanupBatches.updatedAt}
    end`.mapWith(workshopBlobCleanupBatches.updatedAt),
    attemptCount: sql<number>`coalesce((
      select max(${workshopBlobCleanupItems.attemptCount})
      from ${workshopBlobCleanupItems}
      where ${workshopBlobCleanupItems.cleanupBatchId}
        = ${workshopBlobCleanupBatches.cleanupBatchId}
    ), 0)::integer`,
    failureEnvelope: workshopBlobCleanupBatches.failureEnvelope,
    failureHash: workshopBlobCleanupBatches.failureHash,
    packageId: workshopPackages.packageId,
    publisherLabel: workshopPublisherProfiles.publicDisplayName,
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
    publicationIssueConditions(transaction, environment, now),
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
  ).limit(query.limit + 1);
  const page = rows.slice(0, query.limit).map((row) => (
    projectPublicationIssue(row, now)
  ));
  return workshopPublicationCleanupReadModelSchemaV1.parse({
    items: page,
    nextCursor: rows.length > query.limit && page.length > 0 ? {
      plannedAt: page[page.length - 1]!.plannedAt,
      cleanupBatchId: page[page.length - 1]!.cleanupBatchId,
    } : null,
  });
}

export async function readOldestOverdueUploadCleanupIssue(
  transaction: WorkshopDatabaseTransaction,
  environment: WorkshopCleanupAdministrationEnvironment,
  now: Date,
): Promise<WorkshopUploadCleanupItemV1 | null> {
  return (await queryUploadIssues(transaction, environment, now, {
    cursor: null,
    limit: 1,
  })).items[0] ?? null;
}

export async function readOldestOverduePrivateObjectCleanupIssue(
  transaction: WorkshopDatabaseTransaction,
  environment: WorkshopCleanupAdministrationEnvironment,
  now: Date,
): Promise<WorkshopPrivateObjectCleanupItemV1 | null> {
  return (await queryPrivateObjectIssues(transaction, environment, now, {
    cursor: null,
    limit: 1,
  })).items[0] ?? null;
}

export async function readOldestOverduePublicationCleanupIssue(
  transaction: WorkshopDatabaseTransaction,
  environment: WorkshopCleanupAdministrationEnvironment,
  now: Date,
): Promise<WorkshopPublicationCleanupItemV1 | null> {
  return (await queryPublicationIssues(transaction, environment, now, {
    cursor: null,
    limit: 1,
  })).items[0] ?? null;
}

type AuditExpectation = Readonly<
  | { kind: 'upload'; resourceId: string }
  | { kind: 'private-object'; resourceId: string }
  | { kind: 'publication'; resourceId: string }
>;

function eventTypeFor(expectation: AuditExpectation): string {
  switch (expectation.kind) {
    case 'upload': return WORKSHOP_UPLOAD_EXPIRY_REPROCESS_EVENT_TYPE;
    case 'private-object': return WORKSHOP_PRIVATE_OBJECT_GC_REPROCESS_EVENT_TYPE;
    case 'publication': return WORKSHOP_PUBLICATION_CLEANUP_REPROCESS_EVENT_TYPE;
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
  }
}

async function readAuditReplay(
  transaction: WorkshopDatabaseTransaction,
  clientRequestId: string,
  actorProfileId: string,
  expectation: AuditExpectation,
  lock: boolean,
): Promise<string | null> {
  const query = transaction.select({
    eventType: workshopSecurityAuditEvents.eventType,
    actorProfileId: workshopSecurityAuditEvents.actorProfileId,
    detailsEnvelope: workshopSecurityAuditEvents.detailsEnvelope,
  }).from(workshopSecurityAuditEvents).where(eq(
    workshopSecurityAuditEvents.eventId,
    clientRequestId,
  )).limit(1);
  const rows = lock ? await query.for('update') : await query;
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
}

async function lockMutationIdentity(
  transaction: WorkshopDatabaseTransaction,
  clientRequestId: string,
): Promise<void> {
  await transaction.execute(sql`
    select pg_advisory_xact_lock(hashtextextended(${clientRequestId}, 0))
  `);
}

async function readPendingOutbox(
  transaction: WorkshopDatabaseTransaction,
  topic: 'asset_expiry' | 'asset_gc' | 'publication_cleanup',
  aggregateId: string,
) {
  const [row] = await transaction.select().from(workshopCleanupOutbox).where(and(
    eq(workshopCleanupOutbox.topic, topic),
    eq(workshopCleanupOutbox.aggregateId, aggregateId),
  )).limit(1).for('update');
  if (!row) return null;
  try {
    decodeWorkshopCleanupOutboxPayload(row);
  } catch {
    throw integrityFailure('Workshop cleanup Outbox evidence is invalid');
  }
  return row;
}

async function insertAudit(
  transaction: WorkshopDatabaseTransaction,
  input: Readonly<{
    actorProfileId: string;
    subjectProfileId: string | null;
    clientRequestId: string;
    eventType: string;
    detailsEnvelope: unknown;
    occurredAt: Date;
  }>,
): Promise<void> {
  await transaction.insert(workshopSecurityAuditEvents).values({
    eventId: input.clientRequestId,
    eventType: input.eventType,
    actorProfileId: input.actorProfileId,
    subjectProfileId: input.subjectProfileId,
    detailsEnvelope: input.detailsEnvelope,
    occurredAt: input.occurredAt,
  });
}

export function createDrizzleWorkshopCleanupAdministrationPersistence():
WorkshopCleanupAdministrationPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    listUploadCleanup: queryUploadIssues,
    listPrivateObjectCleanup: queryPrivateObjectIssues,
    listPublicationCleanup: queryPublicationIssues,

    async reprocessUploadCleanup(transaction, uploadIntentId, record) {
      const expectation = { kind: 'upload', resourceId: uploadIntentId } as const;
      const replay = await readAuditReplay(
        transaction,
        record.clientRequestId,
        record.actor.profileId,
        expectation,
        false,
      );
      if (replay) {
        const view = (await queryUploadIssues(transaction, record.environment, record.now, {
          cursor: null,
          limit: 1,
        }, uploadIntentId)).items[0] ?? null;
        return Object.freeze({
          data: Object.freeze({ result: 'reprocessing_scheduled' as const, view }),
          createdOutboxId: null,
        });
      }

      const [intent] = await transaction.select({
        ownerProfileId: workshopImageUploadIntents.ownerProfileId,
        rawReconciledAt: workshopImageUploadIntents.rawReconciledAt,
      }).from(workshopImageUploadIntents).where(and(
        eq(workshopImageUploadIntents.uploadIntentId, uploadIntentId),
        eq(workshopImageUploadIntents.environment, record.environment),
      )).limit(1).for('update');
      if (!intent) throw notFound();
      await lockMutationIdentity(transaction, record.clientRequestId);
      const lockedReplay = await readAuditReplay(
        transaction,
        record.clientRequestId,
        record.actor.profileId,
        expectation,
        true,
      );
      if (lockedReplay) {
        const view = (await queryUploadIssues(transaction, record.environment, record.now, {
          cursor: null,
          limit: 1,
        }, uploadIntentId)).items[0] ?? null;
        return Object.freeze({
          data: Object.freeze({ result: 'reprocessing_scheduled' as const, view }),
          createdOutboxId: null,
        });
      }
      if (intent.rawReconciledAt !== null) {
        return Object.freeze({
          data: Object.freeze({ result: 'completed' as const, view: null }),
          createdOutboxId: null,
        });
      }
      const pending = await readPendingOutbox(transaction, 'asset_expiry', uploadIntentId);
      if (pending) {
        const view = (await queryUploadIssues(transaction, record.environment, record.now, {
          cursor: null,
          limit: 1,
        }, uploadIntentId)).items[0] ?? null;
        return Object.freeze({
          data: Object.freeze({ result: 'already_scheduled' as const, view }),
          createdOutboxId: null,
        });
      }
      const viewBefore = (await queryUploadIssues(
        transaction,
        record.environment,
        record.now,
        { cursor: null, limit: 1 },
        uploadIntentId,
      )).items[0];
      if (!viewBefore) throw stateConflict();
      const scheduled = await scheduleAssetExpiryCleanup(transaction, {
        outboxId: record.outboxId,
        uploadIntentId,
        availableAt: record.now,
      });
      if (!scheduled.created) {
        return Object.freeze({
          data: Object.freeze({ result: 'already_scheduled' as const, view: viewBefore }),
          createdOutboxId: null,
        });
      }
      await insertAudit(transaction, {
        actorProfileId: record.actor.profileId,
        subjectProfileId: intent.ownerProfileId,
        clientRequestId: record.clientRequestId,
        eventType: WORKSHOP_UPLOAD_EXPIRY_REPROCESS_EVENT_TYPE,
        detailsEnvelope: uploadExpiryReprocessAuditCodec.encode({
          clientRequestId: record.clientRequestId,
          uploadIntentId,
          outboxId: scheduled.outboxId,
        }),
        occurredAt: record.now,
      });
      const view = (await queryUploadIssues(transaction, record.environment, record.now, {
        cursor: null,
        limit: 1,
      }, uploadIntentId)).items[0] ?? viewBefore;
      return Object.freeze({
        data: Object.freeze({ result: 'reprocessing_scheduled' as const, view }),
        createdOutboxId: scheduled.outboxId,
      });
    },

    async reprocessPrivateObjectCleanup(transaction, privateObjectId, record) {
      const expectation = { kind: 'private-object', resourceId: privateObjectId } as const;
      const replay = await readAuditReplay(
        transaction,
        record.clientRequestId,
        record.actor.profileId,
        expectation,
        false,
      );
      if (replay) {
        const view = (await queryPrivateObjectIssues(
          transaction,
          record.environment,
          record.now,
          { cursor: null, limit: 1 },
          privateObjectId,
        )).items[0] ?? null;
        return Object.freeze({
          data: Object.freeze({ result: 'reprocessing_scheduled' as const, view }),
          createdOutboxId: null,
        });
      }

      const [object] = await transaction.select({
        ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
        state: workshopPrivateImageObjects.state,
        referenceCount: workshopPrivateImageObjects.referenceCount,
        reconciledAt: workshopPrivateImageObjects.reconciledAt,
      }).from(workshopPrivateImageObjects).where(and(
        eq(workshopPrivateImageObjects.privateObjectId, privateObjectId),
        eq(workshopPrivateImageObjects.environment, record.environment),
      )).limit(1).for('update');
      if (!object) throw notFound();
      await lockMutationIdentity(transaction, record.clientRequestId);
      const lockedReplay = await readAuditReplay(
        transaction,
        record.clientRequestId,
        record.actor.profileId,
        expectation,
        true,
      );
      if (lockedReplay) {
        const view = (await queryPrivateObjectIssues(
          transaction,
          record.environment,
          record.now,
          { cursor: null, limit: 1 },
          privateObjectId,
        )).items[0] ?? null;
        return Object.freeze({
          data: Object.freeze({ result: 'reprocessing_scheduled' as const, view }),
          createdOutboxId: null,
        });
      }
      const completed = object.state === 'deleted'
        || (object.state === 'abandoned' && object.reconciledAt !== null)
        || (object.state === 'active' && object.referenceCount > 0);
      if (completed) {
        return Object.freeze({
          data: Object.freeze({ result: 'completed' as const, view: null }),
          createdOutboxId: null,
        });
      }
      const pending = await readPendingOutbox(transaction, 'asset_gc', privateObjectId);
      if (pending) {
        const view = (await queryPrivateObjectIssues(
          transaction,
          record.environment,
          record.now,
          { cursor: null, limit: 1 },
          privateObjectId,
        )).items[0] ?? null;
        return Object.freeze({
          data: Object.freeze({ result: 'already_scheduled' as const, view }),
          createdOutboxId: null,
        });
      }
      const viewBefore = (await queryPrivateObjectIssues(
        transaction,
        record.environment,
        record.now,
        { cursor: null, limit: 1 },
        privateObjectId,
      )).items[0];
      if (!viewBefore) throw stateConflict();
      const scheduled = await scheduleAssetGcCleanup(transaction, {
        outboxId: record.outboxId,
        privateObjectId,
        availableAt: record.now,
      });
      if (!scheduled.created) {
        return Object.freeze({
          data: Object.freeze({ result: 'already_scheduled' as const, view: viewBefore }),
          createdOutboxId: null,
        });
      }
      await insertAudit(transaction, {
        actorProfileId: record.actor.profileId,
        subjectProfileId: object.ownerProfileId,
        clientRequestId: record.clientRequestId,
        eventType: WORKSHOP_PRIVATE_OBJECT_GC_REPROCESS_EVENT_TYPE,
        detailsEnvelope: privateObjectGcReprocessAuditCodec.encode({
          clientRequestId: record.clientRequestId,
          privateObjectId,
          outboxId: scheduled.outboxId,
        }),
        occurredAt: record.now,
      });
      const view = (await queryPrivateObjectIssues(
        transaction,
        record.environment,
        record.now,
        { cursor: null, limit: 1 },
        privateObjectId,
      )).items[0] ?? viewBefore;
      return Object.freeze({
        data: Object.freeze({ result: 'reprocessing_scheduled' as const, view }),
        createdOutboxId: scheduled.outboxId,
      });
    },

    async reprocessPublicationCleanup(transaction, cleanupBatchId, record) {
      const expectation = { kind: 'publication', resourceId: cleanupBatchId } as const;
      const replay = await readAuditReplay(
        transaction,
        record.clientRequestId,
        record.actor.profileId,
        expectation,
        false,
      );
      if (replay) {
        const view = (await queryPublicationIssues(
          transaction,
          record.environment,
          record.now,
          { cursor: null, limit: 1 },
          cleanupBatchId,
        )).items[0] ?? null;
        return Object.freeze({
          data: Object.freeze({ result: 'reprocessing_scheduled' as const, view }),
          createdOutboxId: null,
        });
      }

      const [batch] = await transaction.select({
        sourcePackageRecordId: workshopBlobCleanupBatches.sourcePackageRecordId,
        status: workshopBlobCleanupBatches.status,
        failureEnvelope: workshopBlobCleanupBatches.failureEnvelope,
        failureHash: workshopBlobCleanupBatches.failureHash,
      }).from(workshopBlobCleanupBatches).where(and(
        eq(workshopBlobCleanupBatches.cleanupBatchId, cleanupBatchId),
        eq(workshopBlobCleanupBatches.environment, record.environment),
      )).limit(1).for('update');
      if (!batch) throw notFound();
      decodePublicationFailureEvidence(batch.failureEnvelope, batch.failureHash);
      await lockMutationIdentity(transaction, record.clientRequestId);
      const lockedReplay = await readAuditReplay(
        transaction,
        record.clientRequestId,
        record.actor.profileId,
        expectation,
        true,
      );
      if (lockedReplay) {
        const view = (await queryPublicationIssues(
          transaction,
          record.environment,
          record.now,
          { cursor: null, limit: 1 },
          cleanupBatchId,
        )).items[0] ?? null;
        return Object.freeze({
          data: Object.freeze({ result: 'reprocessing_scheduled' as const, view }),
          createdOutboxId: null,
        });
      }
      if (batch.status === 'succeeded') {
        return Object.freeze({
          data: Object.freeze({ result: 'completed' as const, view: null }),
          createdOutboxId: null,
        });
      }
      const pending = await readPendingOutbox(
        transaction,
        'publication_cleanup',
        cleanupBatchId,
      );
      if (pending) {
        const view = (await queryPublicationIssues(
          transaction,
          record.environment,
          record.now,
          { cursor: null, limit: 1 },
          cleanupBatchId,
        )).items[0] ?? null;
        return Object.freeze({
          data: Object.freeze({ result: 'already_scheduled' as const, view }),
          createdOutboxId: null,
        });
      }
      const viewBefore = (await queryPublicationIssues(
        transaction,
        record.environment,
        record.now,
        { cursor: null, limit: 1 },
        cleanupBatchId,
      )).items[0];
      if (!viewBefore) throw stateConflict();
      const scheduled = await schedulePublicationCleanup(transaction, {
        outboxId: record.outboxId,
        cleanupBatchId,
        availableAt: record.now,
      });
      if (!scheduled.created) {
        return Object.freeze({
          data: Object.freeze({ result: 'already_scheduled' as const, view: viewBefore }),
          createdOutboxId: null,
        });
      }
      const [sourcePackage] = await transaction.select({
        ownerProfileId: workshopPackages.ownerProfileId,
      }).from(workshopPackages).where(eq(
        workshopPackages.packageRecordId,
        batch.sourcePackageRecordId,
      )).limit(1);
      await insertAudit(transaction, {
        actorProfileId: record.actor.profileId,
        subjectProfileId: sourcePackage?.ownerProfileId ?? null,
        clientRequestId: record.clientRequestId,
        eventType: WORKSHOP_PUBLICATION_CLEANUP_REPROCESS_EVENT_TYPE,
        detailsEnvelope: publicationCleanupReprocessAuditCodec.encode({
          clientRequestId: record.clientRequestId,
          cleanupBatchId,
          outboxId: scheduled.outboxId,
        }),
        occurredAt: record.now,
      });
      const view = (await queryPublicationIssues(
        transaction,
        record.environment,
        record.now,
        { cursor: null, limit: 1 },
        cleanupBatchId,
      )).items[0] ?? viewBefore;
      return Object.freeze({
        data: Object.freeze({ result: 'reprocessing_scheduled' as const, view }),
        createdOutboxId: scheduled.outboxId,
      });
    },
  });
}
