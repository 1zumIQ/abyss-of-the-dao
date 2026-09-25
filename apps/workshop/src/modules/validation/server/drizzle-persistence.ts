import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { workshopImageNormalizerVersionSchema } from '@/modules/assets/domain';
import { transitionDisposablePrivateImageToPendingDelete } from '@/modules/assets/server/private-image-gc-transition';
import { scheduleAssetGcCleanup } from '@/modules/cleanup/server/outbox';
import {
  readMaterializedAuthoringDraft,
} from '@/modules/content/server/drizzle-draft-slices';
import {
  hasWorkshopPackageMutationCapability,
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
} from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import { compareBinaryText } from '@/modules/resolution/domain';
import {
  submissionContentCodec,
  submittedVersionSchemaV1,
  validationExecutionReportMatchesLineage,
  type SubmittedVersionV1,
  type ValidationAssetSourceV1,
  type ValidationExecutionReportDataV1,
  type ValidationSnapshotDataV2,
  type WorkshopValidationErrorCode,
} from '@/modules/validation/domain';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopProfileUsage,
  workshopSubmissionPrivateImageReferences,
  workshopSubmissions,
  workshopValidationAdmissionWindows,
  workshopValidationRuns,
  workshopValidationSnapshotPrivateImageSources,
  workshopValidationSnapshots,
  workshopUnpublishedQuotaAllocations,
  WORKSHOP_VALIDATION_ADMISSION_REQUESTS_PER_WINDOW,
  WORKSHOP_VALIDATION_ADMISSION_WINDOW_SECONDS,
  WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS,
  WORKSHOP_VALIDATION_MAX_ACTIVE_RUNS_PER_PROFILE,
  WORKSHOP_VALIDATION_MAX_ATTEMPTS,
  WORKSHOP_VALIDATION_MAX_RECOVERY_RESTARTS,
  WORKSHOP_VALIDATION_MAX_RETAINED_BYTES_PER_PROFILE,
  WORKSHOP_VALIDATION_MAX_RETAINED_SNAPSHOTS_PER_PROFILE,
  WORKSHOP_VALIDATION_MAX_SNAPSHOT_BYTES,
  WORKSHOP_VALIDATION_RETENTION_CLEANUP_BATCH_SIZE,
  WORKSHOP_VALIDATION_RETENTION_DAYS,
  WORKSHOP_VALIDATION_RETENTION_TARGET_BYTES_PER_PROFILE,
  WORKSHOP_VALIDATION_RETENTION_TARGET_SNAPSHOTS_PER_PROFILE,
} from '@/platform/database/schema';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import { v7 as uuidV7 } from 'uuid';

import {
  ValidationCanonicalError,
  assertValidationSnapshotIdentityMatchesRow,
  decodeValidationExecutionReport,
  decodeValidationSnapshotIdentity,
  decodeValidationSnapshotWithLineage,
  encodeSubmissionReviewQueueSummary,
  encodeValidationExecutionReport,
  encodeValidationSnapshot,
  sha256CanonicalJson,
  validationSnapshotIdentitySelection,
} from './canonical';
import { loadInheritedReleaseValidationProjection } from './drizzle-inherited-release-source';
import {
  decodePersistedValidationRun as decodePersistedRun,
  readDrizzleValidationRun,
  readValidationRunRow as readRunRow,
} from './drizzle-run-read';
import type {
  ValidationReleaseAuthoringSnapshotDecoder,
} from './inherited-release-source';
import type {
  AdmittedValidationRunPreparation,
  BeginValidationSubmissionResult,
  ClaimedValidationRun,
  EncodedSubmissionContent,
  LockedSubmissionTarget,
  PreparedValidationRun,
  ValidationPersistenceResult,
  ValidationRunPreparationAdmissionInput,
  ValidationRunPreparationDecision,
  ValidationRunPreparationIdentity,
  ValidationSubmissionCandidate,
  WorkshopValidationPersistence,
} from './persistence';
import {
  encodeValidatedSnapshotSubmissionCandidate,
} from './submission-projection';
export type DrizzleWorkshopValidationPersistenceOptions = Readonly<{
  blobEnvironment: 'preview' | 'production';
  releaseAuthoringSnapshotDecoder: ValidationReleaseAuthoringSnapshotDecoder;
}>;

const failure = <Value = never>(
  code: WorkshopValidationErrorCode,
  retryAfterSeconds?: number,
): ValidationPersistenceResult<Value> => ({
  ok: false,
  code,
  ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
});

function success<Value>(value: Value): ValidationPersistenceResult<Value> {
  return { ok: true, value };
}

function exactCanonicalValue(left: unknown, right: unknown): boolean {
  try {
    return requireCanonicalJson(left) === requireCanonicalJson(right);
  } catch {
    return false;
  }
}

function verifyEncodedSubmissionContent(
  encoded: EncodedSubmissionContent,
): Readonly<{
  content: ReturnType<typeof submissionContentCodec.decode>['data'];
  encoded: EncodedSubmissionContent;
}> | null {
  try {
    const persistedIdentity = sha256CanonicalJson(encoded.envelope);
    if (
      persistedIdentity.sha256 !== encoded.contentHash
      || new TextEncoder().encode(persistedIdentity.canonicalJson).byteLength
        !== encoded.payloadBytes
    ) {
      return null;
    }
    const content = submissionContentCodec.decode(encoded.envelope).data;
    const assetIds = Object.keys(content.assets).sort(compareBinaryText);
    if (
      assetIds.length !== encoded.assetIds.length
      || assetIds.some((assetId, index) => assetId !== encoded.assetIds[index])
    ) {
      return null;
    }
    return Object.freeze({ content, encoded });
  } catch {
    return null;
  }
}

type ValidationSnapshotPersistenceRow = Readonly<{
  contentEnvelope: unknown;
  payloadBytes: number;
  snapshotHash: string;
  packageRecordId: string;
  workItemId: string;
  draftId: string;
  revision: number;
  sourceDraftHash: string;
}>;

function decodeSnapshotRow(
  row: ValidationSnapshotPersistenceRow,
): ValidationSnapshotDataV2 {
  return decodeValidationSnapshotWithLineage(row.contentEnvelope, {
    snapshotHash: row.snapshotHash,
    payloadBytes: row.payloadBytes,
    packageRecordId: row.packageRecordId,
    workItemId: row.workItemId,
    draftId: row.draftId,
    revision: row.revision,
    sourceDraftHash: row.sourceDraftHash,
  }).envelope.data;
}

type ProjectedSubmissionCandidate = Extract<
  ReturnType<typeof encodeValidatedSnapshotSubmissionCandidate>,
  { success: true }
>;

function verifySubmissionCandidateProjection(
  candidate: EncodedSubmissionContent,
  projection: ProjectedSubmissionCandidate,
): ReturnType<typeof verifyEncodedSubmissionContent> {
  const verified = verifyEncodedSubmissionContent(candidate);
  return verified !== null
    && candidate.contentHash === projection.contentHash
    && candidate.payloadBytes === projection.payloadBytes
    && candidate.assetIds.length === projection.assetIds.length
    && candidate.assetIds.every(
      (assetId, index) => assetId === projection.assetIds[index],
    )
    && exactCanonicalValue(candidate.envelope, projection.envelope)
    ? verified
    : null;
}

function validationReportMatchesPersistedCounts(
  report: ValidationExecutionReportDataV1,
  counts: Readonly<{
    errorCount: number | null;
    warningCount: number | null;
    infoCount: number | null;
  }>,
): boolean {
  return report.status === 'completed'
    ? report.summary.errorCount === counts.errorCount
      && report.summary.warningCount === counts.warningCount
      && report.summary.infoCount === counts.infoCount
    : counts.errorCount === null
      && counts.warningCount === null
      && counts.infoCount === null;
}

async function lockUsageLedgers(
  transaction: WorkshopDatabaseTransaction,
  packageRecordId: string,
  requiredProfileIds: readonly string[],
): Promise<readonly Readonly<{
  profileId: string;
  unpublishedContentBytes: number;
}>[] | null> {
  const objectOwners = await transaction.selectDistinct({
    profileId: workshopPrivateImageObjects.ownerProfileId,
  }).from(workshopPrivateImageObjects).where(eq(
    workshopPrivateImageObjects.packageRecordId,
    packageRecordId,
  ));
  const profileIds = [...new Set([
    ...requiredProfileIds,
    ...objectOwners.map(({ profileId }) => profileId),
  ])].sort(compareBinaryText);
  if (profileIds.length === 0) return Object.freeze([]);
  const usages = await transaction.select({
    profileId: workshopProfileUsage.profileId,
    unpublishedContentBytes: workshopProfileUsage.unpublishedContentBytes,
  }).from(workshopProfileUsage).where(inArray(
    workshopProfileUsage.profileId,
    profileIds,
  )).orderBy(asc(workshopProfileUsage.profileId)).for('update');
  if (
    usages.length !== profileIds.length
    || usages.some((usage, index) => usage.profileId !== profileIds[index])
  ) {
    return null;
  }
  return Object.freeze(usages);
}

type SubmissionRow = typeof workshopSubmissions.$inferSelect;

async function projectSubmittedVersion(
  transaction: WorkshopDatabaseTransaction,
  row: SubmissionRow,
  changed: boolean,
): Promise<SubmittedVersionV1 | null> {
  const [snapshot] = await transaction.select({
    ...validationSnapshotIdentitySelection,
    snapshotHash: workshopValidationSnapshots.snapshotHash,
    packageRecordId: workshopValidationSnapshots.packageRecordId,
    workItemId: workshopValidationSnapshots.workItemId,
    draftId: workshopValidationSnapshots.draftId,
    revision: workshopValidationSnapshots.revision,
    sourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
    rulesetVersion: workshopValidationRuns.rulesetVersion,
    reportHash: workshopValidationRuns.reportHash,
  }).from(workshopValidationRuns).innerJoin(
    workshopValidationSnapshots,
    eq(workshopValidationSnapshots.snapshotId, workshopValidationRuns.snapshotId),
  ).where(eq(workshopValidationRuns.validationRunId, row.validationRunId));
  if (!snapshot) return null;
  try {
    const identity = decodeValidationSnapshotIdentity(snapshot);
    assertValidationSnapshotIdentityMatchesRow(identity, snapshot);
    return submittedVersionSchemaV1.parse({
      submissionId: row.submissionId,
      packageRecordId: row.packageRecordId,
      packageId: row.packageId,
      workItemId: row.workItemId,
      draftId: snapshot.draftId,
      revision: snapshot.revision,
      validationRunId: row.validationRunId,
      snapshotHash: snapshot.snapshotHash,
      catalogHash: identity.catalogHash,
      rulesetVersion: snapshot.rulesetVersion,
      reportHash: snapshot.reportHash,
      contentHash: row.contentHash,
      version: row.version,
      workItemStatus: 'awaiting_review',
      submittedAt: row.submittedAt.toISOString(),
      changed,
    });
  } catch {
    return null;
  }
}

function sameTarget(
  target: LockedSubmissionTarget,
  current: Readonly<{
    packageRecordId: string;
    packageId: string;
    workItemId: string;
    draftId: string;
    revision: number;
    contentHash: string;
    payloadBytes: number;
  }>,
): boolean {
  return target.packageRecordId === current.packageRecordId
    && target.packageId === current.packageId
    && target.workItemId === current.workItemId
    && target.draftId === current.draftId
    && target.revision === current.revision
    && target.sourceDraftHash === current.contentHash
    && target.sourceDraftPayloadBytes === current.payloadBytes;
}

async function readReusableValidationRunCandidate(
  transaction: WorkshopDatabaseTransaction,
  identity: ValidationRunPreparationAdmissionInput,
) {
  const candidates = await transaction.select({
    ...validationSnapshotIdentitySelection,
    validationRunId: workshopValidationRuns.validationRunId,
    packageType: workshopPackages.type,
    ownerProfileId: workshopPackages.ownerProfileId,
    packageRecordId: workshopValidationSnapshots.packageRecordId,
    workItemId: workshopValidationSnapshots.workItemId,
    draftId: workshopValidationSnapshots.draftId,
    revision: workshopValidationSnapshots.revision,
    sourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
  }).from(workshopValidationRuns).innerJoin(
    workshopValidationSnapshots,
    eq(
      workshopValidationSnapshots.snapshotId,
      workshopValidationRuns.snapshotId,
    ),
  ).innerJoin(
    workshopAuthoringDrafts,
    and(
      eq(workshopAuthoringDrafts.draftId, workshopValidationSnapshots.draftId),
      eq(workshopAuthoringDrafts.workItemId, workshopValidationSnapshots.workItemId),
    ),
  ).innerJoin(
    workshopPackageVersionWorkflows,
    and(
      eq(
        workshopPackageVersionWorkflows.workItemId,
        workshopValidationSnapshots.workItemId,
      ),
      eq(
        workshopPackageVersionWorkflows.packageRecordId,
        workshopValidationSnapshots.packageRecordId,
      ),
    ),
  ).innerJoin(
    workshopPackages,
    eq(
      workshopPackages.packageRecordId,
      workshopValidationSnapshots.packageRecordId,
    ),
  ).where(and(
    eq(workshopValidationSnapshots.draftId, identity.draftId),
    eq(workshopValidationSnapshots.revision, identity.expectedRevision),
    eq(workshopValidationRuns.rulesetVersion, identity.rulesetVersion),
    inArray(workshopValidationRuns.status, ['queued', 'running', 'completed']),
    eq(workshopAuthoringDrafts.revision, identity.expectedRevision),
    eq(
      workshopValidationSnapshots.sourceDraftHash,
      workshopAuthoringDrafts.contentHash,
    ),
    isNull(workshopAuthoringDrafts.frozenAt),
    eq(workshopPackageVersionWorkflows.status, 'draft'),
    isNull(workshopPackages.deletedAt),
  )).orderBy(desc(workshopValidationRuns.createdAt)).limit(
    WORKSHOP_VALIDATION_MAX_RETAINED_SNAPSHOTS_PER_PROFILE,
  );
  for (const candidate of candidates) {
    if (!hasWorkshopPackageMutationCapability(
      identity.actor,
      candidate.packageType,
      candidate.ownerProfileId,
      'submit_owned_mod',
    )) {
      continue;
    }
    try {
      const snapshotIdentity = decodeValidationSnapshotIdentity(candidate);
      assertValidationSnapshotIdentityMatchesRow(snapshotIdentity, candidate);
      if (
        identity.catalogHash === undefined
        || snapshotIdentity.catalogHash === identity.catalogHash
      ) {
        return candidate;
      }
    } catch {
      continue;
    }
  }
  return null;
}

async function findExactReusableValidationRun(
  transaction: WorkshopDatabaseTransaction,
  identity: ValidationRunPreparationIdentity & Readonly<{ catalogHash: string }>,
): Promise<ValidationPersistenceResult<PreparedValidationRun | null>> {
  const candidate = await readReusableValidationRunCandidate(
    transaction,
    identity,
  );
  if (candidate === null) return success(null);
  const run = await readRunRow(transaction, candidate.validationRunId);
  if (!run) return failure('VALIDATION_INFRASTRUCTURE_FAILED');
  const persisted = await decodePersistedRun(transaction, run);
  if (
    persisted === null
    || persisted.catalogHash !== identity.catalogHash
    || persisted.rulesetVersion !== identity.rulesetVersion
    || persisted.currentRevision !== identity.expectedRevision
    || persisted.currentWorkflowStatus !== 'draft'
    || persisted.draftFrozen
  ) {
    return failure('VALIDATION_INFRASTRUCTURE_FAILED');
  }
  return success(Object.freeze({
    validationRunId: persisted.validationRunId,
    created: false,
    run: persisted,
  }));
}

function matchesValidationPreparationAdmission(
  admission: AdmittedValidationRunPreparation,
  identity: ValidationRunPreparationIdentity,
): boolean {
  return admission.actor.profileId === identity.actor.profileId
    && admission.actor.publisherId === identity.actor.publisherId
    && admission.draftId === identity.draftId
    && admission.expectedRevision === identity.expectedRevision
    && admission.rulesetVersion === identity.rulesetVersion;
}

async function consumeValidationPreparationAdmission(
  transaction: WorkshopDatabaseTransaction,
  identity: ValidationRunPreparationIdentity,
): Promise<ValidationPersistenceResult<void>> {
  const admissionWindow = sql.raw(
    `interval '${WORKSHOP_VALIDATION_ADMISSION_WINDOW_SECONDS} seconds'`,
  );
  const [admitted] = await transaction.update(
    workshopValidationAdmissionWindows,
  ).set({
    windowStartedAt: sql`case
      when ${workshopValidationAdmissionWindows.windowStartedAt}
        <= statement_timestamp() - ${admissionWindow}
      then statement_timestamp()
      else ${workshopValidationAdmissionWindows.windowStartedAt}
    end`,
    acceptedCount: sql`case
      when ${workshopValidationAdmissionWindows.windowStartedAt}
        <= statement_timestamp() - ${admissionWindow}
      then 1
      else ${workshopValidationAdmissionWindows.acceptedCount} + 1
    end`,
    updatedAt: sql`statement_timestamp()`,
  }).where(and(
    eq(
      workshopValidationAdmissionWindows.profileId,
      identity.actor.profileId,
    ),
    sql`(
      ${workshopValidationAdmissionWindows.windowStartedAt}
        <= statement_timestamp() - ${admissionWindow}
      or ${workshopValidationAdmissionWindows.acceptedCount} <
        ${sql.raw(String(WORKSHOP_VALIDATION_ADMISSION_REQUESTS_PER_WINDOW))}
    )`,
  )).returning({
    profileId: workshopValidationAdmissionWindows.profileId,
  });
  return admitted
    ? success(undefined)
    : failure('VALIDATION_RATE_LIMITED', 60);
}

async function admitValidationPreparation(
  transaction: WorkshopDatabaseTransaction,
  identity: ValidationRunPreparationAdmissionInput,
): Promise<ValidationPersistenceResult<ValidationRunPreparationDecision>> {
  const { actor } = identity;
  await transaction.insert(workshopValidationAdmissionWindows).values({
    profileId: actor.profileId,
  }).onConflictDoNothing();
  const [window] = await transaction.select({
    profileId: workshopValidationAdmissionWindows.profileId,
  }).from(workshopValidationAdmissionWindows).where(eq(
    workshopValidationAdmissionWindows.profileId,
    actor.profileId,
  )).for('update');
  if (!window) return failure('VALIDATION_INFRASTRUCTURE_FAILED');

  if (identity.catalogHash === undefined) {
    const candidate = await readReusableValidationRunCandidate(
      transaction,
      identity,
    );
    if (candidate !== null) {
      return success(Object.freeze({ kind: 'catalog_required' as const }));
    }
  } else {
    const reusable = await findExactReusableValidationRun(
      transaction,
      identity as ValidationRunPreparationIdentity & { catalogHash: string },
    );
    if (!reusable.ok) return reusable;
    if (reusable.value !== null) {
      return success(Object.freeze({
        kind: 'reused' as const,
        prepared: reusable.value,
      }));
    }
  }

  const [retention] = await transaction.select({
    count: sql<number>`count(*)::integer`,
    payloadBytes: sql<number>`
      coalesce(sum(${workshopValidationSnapshots.payloadBytes}), 0)::double precision
    `,
  }).from(workshopValidationSnapshots).innerJoin(
    workshopAuthoringDrafts,
    eq(workshopAuthoringDrafts.draftId, workshopValidationSnapshots.draftId),
  ).innerJoin(
    workshopPackageVersionWorkflows,
    eq(workshopPackageVersionWorkflows.workItemId, workshopValidationSnapshots.workItemId),
  ).where(and(
    eq(workshopValidationSnapshots.createdByProfileId, actor.profileId),
    isNull(workshopAuthoringDrafts.frozenAt),
    eq(workshopPackageVersionWorkflows.status, 'draft'),
  ));
  let retainedCount = retention?.count ?? 0;
  let retainedBytes = retention?.payloadBytes ?? 0;
  const aboveRetentionTarget = retainedCount >=
      WORKSHOP_VALIDATION_RETENTION_TARGET_SNAPSHOTS_PER_PROFILE
    || retainedBytes + WORKSHOP_VALIDATION_MAX_SNAPSHOT_BYTES >
      WORKSHOP_VALIDATION_RETENTION_TARGET_BYTES_PER_PROFILE;
  const retentionAge = sql.raw(
    `interval '${WORKSHOP_VALIDATION_RETENTION_DAYS} days'`,
  );
  const eligible = sql<boolean>`(
    exists (
      select 1
      from workshop_authoring_drafts as retention_draft
      join workshop_package_version_workflows as retention_workflow
        on retention_workflow.work_item_id = retention_draft.work_item_id
      where retention_draft.draft_id = ${workshopValidationSnapshots.draftId}
        and retention_draft.frozen_at is null
        and retention_workflow.status = 'draft'
    )
    and not exists (
      select 1
      from workshop_submissions as retained_submission
      join workshop_validation_runs as retained_submission_run
        on retained_submission_run.validation_run_id =
          retained_submission.validation_run_id
      where retained_submission_run.snapshot_id =
        ${workshopValidationSnapshots.snapshotId}
    )
    and not exists (
      select 1 from workshop_validation_runs as retained_run
      where retained_run.snapshot_id = ${workshopValidationSnapshots.snapshotId}
        and retained_run.status in ('queued', 'running')
    )
  )`;
  const candidates = await transaction.select({
    snapshotId: workshopValidationSnapshots.snapshotId,
    payloadBytes: workshopValidationSnapshots.payloadBytes,
    expired: sql<boolean>`
      ${workshopValidationSnapshots.createdAt}
        <= statement_timestamp() - ${retentionAge}
    `,
  }).from(workshopValidationSnapshots).where(and(
    eq(workshopValidationSnapshots.createdByProfileId, actor.profileId),
    eligible,
    aboveRetentionTarget
      ? undefined
      : lte(
          workshopValidationSnapshots.createdAt,
          sql`statement_timestamp() - ${retentionAge}`,
        ),
  )).orderBy(
    asc(workshopValidationSnapshots.createdAt),
    asc(workshopValidationSnapshots.snapshotId),
  ).limit(WORKSHOP_VALIDATION_RETENTION_CLEANUP_BATCH_SIZE);

  const deleteSnapshotIds: string[] = [];
  for (const snapshot of candidates) {
    const aboveTarget = retainedCount >=
        WORKSHOP_VALIDATION_RETENTION_TARGET_SNAPSHOTS_PER_PROFILE
      || retainedBytes + WORKSHOP_VALIDATION_MAX_SNAPSHOT_BYTES >
        WORKSHOP_VALIDATION_RETENTION_TARGET_BYTES_PER_PROFILE;
    if (!snapshot.expired && !aboveTarget) break;
    deleteSnapshotIds.push(snapshot.snapshotId);
    retainedCount -= 1;
    retainedBytes -= snapshot.payloadBytes;
  }
  if (deleteSnapshotIds.length > 0) {
    await transaction.delete(workshopValidationSnapshots).where(inArray(
      workshopValidationSnapshots.snapshotId,
      deleteSnapshotIds,
    ));
  }

  const [active] = await transaction.select({
    count: sql<number>`count(*)::integer`,
  }).from(workshopValidationRuns).where(and(
    eq(workshopValidationRuns.createdByProfileId, actor.profileId),
    inArray(workshopValidationRuns.status, ['queued', 'running']),
  ));
  if (
    (active?.count ?? WORKSHOP_VALIDATION_MAX_ACTIVE_RUNS_PER_PROFILE)
      >= WORKSHOP_VALIDATION_MAX_ACTIVE_RUNS_PER_PROFILE
  ) {
    return failure('VALIDATION_CAPACITY_EXCEEDED', 60);
  }
  if (
    retainedCount >= WORKSHOP_VALIDATION_MAX_RETAINED_SNAPSHOTS_PER_PROFILE
    || retainedBytes + WORKSHOP_VALIDATION_MAX_SNAPSHOT_BYTES >
      WORKSHOP_VALIDATION_MAX_RETAINED_BYTES_PER_PROFILE
  ) {
    return failure('VALIDATION_SNAPSHOT_QUOTA_EXCEEDED');
  }

  const admissionWindow = sql.raw(
    `interval '${WORKSHOP_VALIDATION_ADMISSION_WINDOW_SECONDS} seconds'`,
  );
  const [available] = await transaction.select({
    profileId: workshopValidationAdmissionWindows.profileId,
  }).from(workshopValidationAdmissionWindows).where(and(
    eq(workshopValidationAdmissionWindows.profileId, actor.profileId),
    sql`(
      ${workshopValidationAdmissionWindows.windowStartedAt}
        <= statement_timestamp() - ${admissionWindow}
      or ${workshopValidationAdmissionWindows.acceptedCount} <
        ${sql.raw(String(WORKSHOP_VALIDATION_ADMISSION_REQUESTS_PER_WINDOW))}
    )`,
  )).limit(1);
  return available
    ? success(Object.freeze({
        kind: 'admitted' as const,
        actor: identity.actor,
        draftId: identity.draftId,
        expectedRevision: identity.expectedRevision,
        rulesetVersion: identity.rulesetVersion,
      }))
    : failure('VALIDATION_RATE_LIMITED', 60);
}

export function createDrizzleWorkshopValidationPersistence(
  options: DrizzleWorkshopValidationPersistenceOptions,
): WorkshopValidationPersistence<WorkshopDatabaseTransaction> {
  const persistence: WorkshopValidationPersistence<WorkshopDatabaseTransaction> = {
    admitRunPreparation: admitValidationPreparation,

    async prepareRun(transaction, record) {
      const identity: ValidationRunPreparationIdentity = {
        actor: record.actor,
        draftId: record.draftId,
        expectedRevision: record.expectedRevision,
        rulesetVersion: record.registry.rulesetVersion,
      };
      if (
        !matchesValidationPreparationAdmission(record.admission, identity)
      ) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }
      const [lookup] = await transaction.select({
        packageRecordId: workshopPackages.packageRecordId,
        workItemId: workshopPackageVersionWorkflows.workItemId,
      }).from(workshopAuthoringDrafts).innerJoin(
        workshopPackageVersionWorkflows,
        eq(
          workshopPackageVersionWorkflows.workItemId,
          workshopAuthoringDrafts.workItemId,
        ),
      ).innerJoin(
        workshopPackages,
        eq(
          workshopPackages.packageRecordId,
          workshopPackageVersionWorkflows.packageRecordId,
        ),
      ).where(eq(workshopAuthoringDrafts.draftId, record.draftId));
      if (!lookup) return failure('DRAFT_NOT_FOUND');

      const [packageRow] = await transaction.select({
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        packageType: workshopPackages.type,
        ownerProfileId: workshopPackages.ownerProfileId,
      }).from(workshopPackages).where(and(
        eq(workshopPackages.packageRecordId, lookup.packageRecordId),
        isNull(workshopPackages.deletedAt),
      )).for('update');
      if (
        !packageRow?.packageId
        || !hasWorkshopPackageMutationCapability(
          record.actor,
          packageRow.packageType,
          packageRow.ownerProfileId,
          'submit_owned_mod',
        )
      ) {
        return failure('DRAFT_NOT_FOUND');
      }

      const [workflow] = await transaction.select({
        workItemId: workshopPackageVersionWorkflows.workItemId,
        status: workshopPackageVersionWorkflows.status,
        baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
      }).from(workshopPackageVersionWorkflows).where(and(
        eq(workshopPackageVersionWorkflows.workItemId, lookup.workItemId),
        eq(
          workshopPackageVersionWorkflows.packageRecordId,
          packageRow.packageRecordId,
        ),
      )).for('update');
      if (!workflow) return failure('DRAFT_NOT_FOUND');

      const [draft] = await transaction.select({
        draftId: workshopAuthoringDrafts.draftId,
        revision: workshopAuthoringDrafts.revision,
        contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
        contentHash: workshopAuthoringDrafts.contentHash,
        payloadBytes: workshopAuthoringDrafts.payloadBytes,
        baseContentHash: workshopAuthoringDrafts.baseContentHash,
        basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
        frozenAt: workshopAuthoringDrafts.frozenAt,
      }).from(workshopAuthoringDrafts).where(and(
        eq(workshopAuthoringDrafts.draftId, record.draftId),
        eq(workshopAuthoringDrafts.workItemId, workflow.workItemId),
      )).for('update');
      if (!draft) return failure('DRAFT_NOT_FOUND');
      if (workflow.status !== 'draft' || draft.frozenAt !== null) {
        return failure('DRAFT_NOT_EDITABLE');
      }
      if (draft.revision !== record.expectedRevision) {
        return failure('DRAFT_REVISION_CONFLICT');
      }
      let decodedDraft: Awaited<ReturnType<typeof readMaterializedAuthoringDraft>>;
      try {
        decodedDraft = await readMaterializedAuthoringDraft(transaction, draft);
      } catch {
        return failure('SOURCE_BINDING_INVALID');
      }

      let baseRelease: ValidationSnapshotDataV2['baseRelease'] = null;
      let inheritedAssetSources: Readonly<Record<string, ValidationAssetSourceV1>> = {};
      if (workflow.baseReleaseId !== null) {
        const inherited = await loadInheritedReleaseValidationProjection(
          transaction,
          {
            baseReleaseId: workflow.baseReleaseId,
            packageRecordId: packageRow.packageRecordId,
            packageId: packageRow.packageId,
            packageType: packageRow.packageType,
            blobEnvironment: options.blobEnvironment,
            draftAssets: decodedDraft.data.assets,
          },
          options.releaseAuthoringSnapshotDecoder,
        );
        if (!inherited) return failure('SOURCE_BINDING_INVALID');
        baseRelease = inherited.baseRelease;
        inheritedAssetSources = inherited.assetSources;
      }

      const privateReferences = await transaction.select({
        assetId: workshopDraftPrivateImageReferences.assetId,
        packageRecordId: workshopDraftPrivateImageReferences.packageRecordId,
        privateObjectId: workshopDraftPrivateImageReferences.privateObjectId,
        objectPackageRecordId: workshopPrivateImageObjects.packageRecordId,
        objectOwnerProfileId: workshopPrivateImageObjects.ownerProfileId,
        environment: workshopPrivateImageObjects.environment,
        state: workshopPrivateImageObjects.state,
        blobId: workshopPrivateImageObjects.blobId,
        sha256: workshopPrivateImageObjects.sha256,
        mimeType: workshopPrivateImageObjects.mimeType,
        normalizerVersion: workshopPrivateImageObjects.normalizerVersion,
        width: workshopPrivateImageObjects.width,
        height: workshopPrivateImageObjects.height,
        byteLength: workshopPrivateImageObjects.byteLength,
        blurDataUrl: workshopPrivateImageObjects.blurDataUrl,
        quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
      }).from(workshopDraftPrivateImageReferences).innerJoin(
        workshopPrivateImageObjects,
        eq(
          workshopPrivateImageObjects.privateObjectId,
          workshopDraftPrivateImageReferences.privateObjectId,
        ),
      ).where(eq(
        workshopDraftPrivateImageReferences.draftId,
        record.draftId,
      )).orderBy(asc(workshopDraftPrivateImageReferences.assetId));

      const draftAssets = decodedDraft.data.assets;
      const assetSources: Record<string, ValidationAssetSourceV1> = {
        ...inheritedAssetSources,
      };
      for (const reference of privateReferences) {
        const assetId = `asset_${reference.assetId}`;
        const draftAsset = draftAssets[assetId];
        const normalizerVersion = workshopImageNormalizerVersionSchema.safeParse(
          reference.normalizerVersion,
        );
        if (
          !draftAsset
          || draftAsset.source.kind !== 'draft_private'
          || draftAsset.source.privateObjectId !== reference.privateObjectId
          || draftAsset.blobId !== reference.blobId
          || reference.packageRecordId !== packageRow.packageRecordId
          || reference.objectPackageRecordId !== packageRow.packageRecordId
          || (
            packageRow.packageType === 'mod'
            && reference.objectOwnerProfileId !== record.actor.profileId
          )
          || reference.environment !== options.blobEnvironment
          || reference.state !== 'active'
          || reference.mimeType !== 'image/webp'
          || !normalizerVersion.success
          || reference.quotaReleasedAt !== null
        ) {
          return failure('SOURCE_BINDING_INVALID');
        }
        assetSources[assetId] = {
          kind: 'draft_private',
          environment: reference.environment,
          privateObjectId: reference.privateObjectId,
          blobId: reference.blobId,
          sha256: reference.sha256,
          mimeType: reference.mimeType,
          normalizerVersion: normalizerVersion.data,
          width: reference.width,
          height: reference.height,
          byteLength: reference.byteLength,
          blurDataURL: reference.blurDataUrl,
        };
      }
      if (
        Object.keys(draftAssets).length !== Object.keys(assetSources).length
      ) {
        return failure('SOURCE_BINDING_INVALID');
      }

      let encodedSnapshot: ReturnType<typeof encodeValidationSnapshot>;
      try {
        encodedSnapshot = encodeValidationSnapshot({
          packageRecordId: packageRow.packageRecordId,
          packageId: packageRow.packageId,
          packageType: packageRow.packageType,
          workItemId: workflow.workItemId,
          draftId: record.draftId,
          revision: draft.revision,
          sourceDraftHash: draft.contentHash,
          baseRelease,
          draft: decodedDraft.envelope,
          assetSources,
          catalogHash: record.catalog.catalogHash,
          trustedCatalog: record.catalog.envelope,
        });
      } catch (error) {
        return error instanceof ValidationCanonicalError
          ? failure('VALIDATION_INFRASTRUCTURE_FAILED')
          : failure('SOURCE_BINDING_INVALID');
      }
      const snapshotPayloadBytes = encodedSnapshot.payloadBytes;
      if (snapshotPayloadBytes > WORKSHOP_VALIDATION_MAX_SNAPSHOT_BYTES) {
        return failure('VALIDATION_SNAPSHOT_QUOTA_EXCEEDED');
      }

      const [existingSnapshot] = await transaction.select({
        snapshotId: workshopValidationSnapshots.snapshotId,
      }).from(workshopValidationSnapshots).where(and(
        eq(workshopValidationSnapshots.draftId, record.draftId),
        eq(workshopValidationSnapshots.revision, draft.revision),
        eq(workshopValidationSnapshots.snapshotHash, encodedSnapshot.snapshotHash),
      ));
      const snapshotId = existingSnapshot?.snapshotId ?? record.snapshotId;
      if (!existingSnapshot) {
        await transaction.insert(workshopValidationSnapshots).values({
          snapshotId,
          packageRecordId: packageRow.packageRecordId,
          workItemId: workflow.workItemId,
          draftId: record.draftId,
          revision: draft.revision,
          sourceDraftHash: draft.contentHash,
          snapshotHash: encodedSnapshot.snapshotHash,
          contentEnvelope: encodedSnapshot.envelope,
          payloadBytes: snapshotPayloadBytes,
          createdByProfileId: record.actor.profileId,
        });
        if (privateReferences.length > 0) {
          await transaction.insert(workshopValidationSnapshotPrivateImageSources).values(
            privateReferences.map((reference) => ({
              snapshotId,
              packageRecordId: packageRow.packageRecordId,
              assetId: reference.assetId,
              privateObjectId: reference.privateObjectId,
              blobId: reference.blobId,
            })),
          );
        }
      }

      const [reusable] = await transaction.select({
        validationRunId: workshopValidationRuns.validationRunId,
      }).from(workshopValidationRuns).where(and(
        eq(workshopValidationRuns.snapshotId, snapshotId),
        eq(
          workshopValidationRuns.rulesetVersion,
          record.registry.rulesetVersion,
        ),
        inArray(workshopValidationRuns.status, ['queued', 'running', 'completed']),
      )).orderBy(desc(workshopValidationRuns.createdAt)).limit(1);
      if (reusable) {
        const reusableRow = await readRunRow(
          transaction,
          reusable.validationRunId,
        );
        const reusableRun = reusableRow === undefined
          ? null
          : await decodePersistedRun(transaction, reusableRow);
        return reusableRun === null
          ? failure('VALIDATION_INFRASTRUCTURE_FAILED')
          : success({
              validationRunId: reusable.validationRunId,
              created: false,
              run: reusableRun,
            });
      }

      const consumed = await consumeValidationPreparationAdmission(
        transaction,
        identity,
      );
      if (!consumed.ok) return consumed;
      const [insertedRun] = await transaction.insert(workshopValidationRuns).values({
        validationRunId: record.validationRunId,
        snapshotId,
        rulesetVersion: record.registry.rulesetVersion,
        createdByProfileId: record.actor.profileId,
      }).returning();
      if (!insertedRun) return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      const preparedRun = await decodePersistedRun(transaction, insertedRun);
      return preparedRun === null
        ? failure('VALIDATION_INFRASTRUCTURE_FAILED')
        : success({
            validationRunId: record.validationRunId,
            created: true,
            run: preparedRun,
          });
    },

    async claimRun(transaction, validationRunId, workflowRunId, claimToken) {
      const run = await readRunRow(transaction, validationRunId, true);
      if (!run) return failure('VALIDATION_RUN_NOT_FOUND');
      if (run.status === 'completed' || run.status === 'failed') {
        const settled = await decodePersistedRun(transaction, run);
        return settled
          ? success({ kind: 'settled' as const, run: settled })
          : failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }
      if (
        run.workflowRunId !== null
        && run.workflowRunId !== workflowRunId
      ) {
        const active = await decodePersistedRun(transaction, run);
        return active
          ? success({
              kind: 'busy' as const,
              run: active,
              retryAfterSeconds: run.status === 'queued'
                ? 1
                : WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS + 1,
            })
          : failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }

      const [snapshotRow] = await transaction.select({
        contentEnvelope: workshopValidationSnapshots.contentEnvelope,
        payloadBytes: workshopValidationSnapshots.payloadBytes,
        snapshotHash: workshopValidationSnapshots.snapshotHash,
        packageRecordId: workshopValidationSnapshots.packageRecordId,
        workItemId: workshopValidationSnapshots.workItemId,
        draftId: workshopValidationSnapshots.draftId,
        revision: workshopValidationSnapshots.revision,
        sourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
      }).from(workshopValidationSnapshots).where(eq(
        workshopValidationSnapshots.snapshotId,
        run.snapshotId,
      ));
      if (!snapshotRow) return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      let snapshot: ValidationSnapshotDataV2;
      try {
        snapshot = decodeValidationSnapshotWithLineage(
          snapshotRow.contentEnvelope,
          {
            snapshotHash: snapshotRow.snapshotHash,
            payloadBytes: snapshotRow.payloadBytes,
            packageRecordId: snapshotRow.packageRecordId,
            workItemId: snapshotRow.workItemId,
            draftId: snapshotRow.draftId,
            revision: snapshotRow.revision,
            sourceDraftHash: snapshotRow.sourceDraftHash,
          },
        ).envelope.data;
      } catch {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }

      const exhausted = run.status === 'running'
        && run.attemptCount >= WORKSHOP_VALIDATION_MAX_ATTEMPTS;
      const nextGeneration = exhausted
        ? run.claimGeneration
        : run.status === 'queued'
          ? 1
          : run.claimGeneration + 1;
      const conditions = run.status === 'queued'
        ? and(
            eq(workshopValidationRuns.validationRunId, validationRunId),
            eq(workshopValidationRuns.status, 'queued'),
            or(
              isNull(workshopValidationRuns.workflowRunId),
              eq(workshopValidationRuns.workflowRunId, workflowRunId),
            ),
          )
        : and(
            eq(workshopValidationRuns.validationRunId, validationRunId),
            eq(workshopValidationRuns.status, 'running'),
            eq(workshopValidationRuns.workflowRunId, workflowRunId),
            eq(workshopValidationRuns.claimGeneration, run.claimGeneration),
            lte(workshopValidationRuns.claimExpiresAt, sql`statement_timestamp()`),
          );
      const leaseInterval = sql.raw(
        `interval '${WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS} seconds'`,
      );
      const [claimed] = await transaction.update(workshopValidationRuns).set({
        status: 'running',
        claimToken,
        claimGeneration: nextGeneration,
        attemptCount: nextGeneration,
        claimAcquiredAt: sql`statement_timestamp()`,
        claimExpiresAt: sql`statement_timestamp() + ${leaseInterval}`,
        ...(run.status === 'queued'
          ? {
              workflowRunId,
              dispatchAcknowledgedAt: sql`coalesce(
                ${workshopValidationRuns.dispatchAcknowledgedAt},
                statement_timestamp()
              )`,
              dispatchLeaseToken: null,
              dispatchLeaseExpiresAt: null,
              dispatchUpdatedAt: sql`statement_timestamp()`,
              startedAt: sql`statement_timestamp()`,
            }
          : {}),
        updatedAt: sql`statement_timestamp()`,
      }).where(conditions).returning();
      if (!claimed) {
        if (run.status === 'running') {
          const active = await decodePersistedRun(transaction, run);
          return active
            ? success({
                kind: 'busy' as const,
                run: active,
                retryAfterSeconds: WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS + 1,
              })
            : failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }

      const claimedRun = await decodePersistedRun(transaction, claimed);
      if (claimedRun === null) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }
      const value: ClaimedValidationRun = Object.freeze({
        claim: Object.freeze({
          validationRunId,
          workflowRunId,
          claimToken,
          claimGeneration: claimed.claimGeneration,
        }),
        run: claimedRun,
        snapshotId: run.snapshotId,
        snapshotHash: snapshotRow.snapshotHash,
        rulesetVersion: run.rulesetVersion,
        snapshot,
        attemptCount: claimed.attemptCount,
        canRetry: claimed.attemptCount < WORKSHOP_VALIDATION_MAX_ATTEMPTS,
        deadlineAt: run.deadlineAt,
      });
      return success({
        kind: exhausted ? 'exhausted' as const : 'claimed' as const,
        value,
      });
    },

    async claimRunForRecovery(transaction, recovery, claimToken) {
      const [eligible] = await transaction.select({
        validationRunId: workshopValidationRuns.validationRunId,
      }).from(workshopValidationRuns).where(and(
        eq(workshopValidationRuns.validationRunId, recovery.validationRunId),
        eq(workshopValidationRuns.status, 'running'),
        eq(workshopValidationRuns.workflowRunId, recovery.workflowRunId),
        eq(workshopValidationRuns.claimToken, recovery.claimToken),
        eq(workshopValidationRuns.claimGeneration, recovery.claimGeneration),
        eq(
          workshopValidationRuns.recoveryAttemptCount,
          WORKSHOP_VALIDATION_MAX_RECOVERY_RESTARTS,
        ),
        eq(
          workshopValidationRuns.recoveryAttemptCount,
          recovery.recoveryAttemptCount,
        ),
        eq(workshopValidationRuns.recoveryObservedAt, recovery.recoveryObservedAt),
        lte(workshopValidationRuns.deadlineAt, sql`statement_timestamp()`),
        lte(workshopValidationRuns.claimExpiresAt, sql`statement_timestamp()`),
      )).limit(1).for('update');
      if (!eligible) return success(null);
      const claimed = await persistence.claimRun(
        transaction,
        recovery.validationRunId,
        recovery.workflowRunId,
        claimToken,
      );
      if (!claimed.ok) return claimed;
      return claimed.value.kind === 'claimed' || claimed.value.kind === 'exhausted'
        ? claimed
        : failure('VALIDATION_INFRASTRUCTURE_FAILED');
    },

    async renewRunClaim(transaction, claim) {
      const leaseInterval = sql.raw(
        `interval '${WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS} seconds'`,
      );
      const [renewed] = await transaction.update(workshopValidationRuns).set({
        claimAcquiredAt: sql`statement_timestamp()`,
        claimExpiresAt: sql`statement_timestamp() + ${leaseInterval}`,
        updatedAt: sql`statement_timestamp()`,
      }).where(and(
        eq(workshopValidationRuns.validationRunId, claim.validationRunId),
        eq(workshopValidationRuns.status, 'running'),
        eq(workshopValidationRuns.workflowRunId, claim.workflowRunId),
        eq(workshopValidationRuns.claimToken, claim.claimToken),
        eq(workshopValidationRuns.claimGeneration, claim.claimGeneration),
        gt(workshopValidationRuns.claimExpiresAt, sql`statement_timestamp()`),
        sql`${workshopValidationRuns.claimExpiresAt}
          < statement_timestamp() + ${leaseInterval}`,
      )).returning({
        validationRunId: workshopValidationRuns.validationRunId,
      });
      if (renewed) return success(claim);

      // An immediate or concurrent renewal can already hold this fence at the
      // full lease horizon. That is an idempotent success, not a lost claim.
      const [active] = await transaction.select({
        validationRunId: workshopValidationRuns.validationRunId,
      }).from(workshopValidationRuns).where(and(
        eq(workshopValidationRuns.validationRunId, claim.validationRunId),
        eq(workshopValidationRuns.status, 'running'),
        eq(workshopValidationRuns.workflowRunId, claim.workflowRunId),
        eq(workshopValidationRuns.claimToken, claim.claimToken),
        eq(workshopValidationRuns.claimGeneration, claim.claimGeneration),
        gt(workshopValidationRuns.claimExpiresAt, sql`statement_timestamp()`),
      )).limit(1);
      return active ? success(claim) : failure('VALIDATION_INFRASTRUCTURE_FAILED');
    },

    async releaseRunClaim(transaction, claim) {
      const [released] = await transaction.update(workshopValidationRuns).set({
        claimExpiresAt: sql`statement_timestamp()`,
        updatedAt: sql`statement_timestamp()`,
      }).where(and(
        eq(workshopValidationRuns.validationRunId, claim.validationRunId),
        eq(workshopValidationRuns.status, 'running'),
        eq(workshopValidationRuns.workflowRunId, claim.workflowRunId),
        eq(workshopValidationRuns.claimToken, claim.claimToken),
        eq(workshopValidationRuns.claimGeneration, claim.claimGeneration),
        gt(workshopValidationRuns.claimExpiresAt, sql`statement_timestamp()`),
      )).returning({
        validationRunId: workshopValidationRuns.validationRunId,
      });
      return released
        ? success(claim)
        : failure('VALIDATION_INFRASTRUCTURE_FAILED');
    },

    async finalizeRun(transaction, record) {
      const encodedReport = encodeValidationExecutionReport(record.report);
      const report = encodedReport.envelope.data;
      const activeRun = await readRunRow(
        transaction,
        record.claim.validationRunId,
        true,
      );
      if (
        !activeRun
        || activeRun.status !== 'running'
        || activeRun.startedAt === null
        || activeRun.workflowRunId !== record.claim.workflowRunId
        || activeRun.claimToken !== record.claim.claimToken
        || activeRun.claimGeneration !== record.claim.claimGeneration
      ) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }
      const [snapshotRow] = await transaction.select({
        contentEnvelope: workshopValidationSnapshots.contentEnvelope,
        payloadBytes: workshopValidationSnapshots.payloadBytes,
        snapshotHash: workshopValidationSnapshots.snapshotHash,
        packageRecordId: workshopValidationSnapshots.packageRecordId,
        workItemId: workshopValidationSnapshots.workItemId,
        draftId: workshopValidationSnapshots.draftId,
        revision: workshopValidationSnapshots.revision,
        sourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
      }).from(workshopValidationSnapshots).where(eq(
        workshopValidationSnapshots.snapshotId,
        activeRun.snapshotId,
      ));
      if (!snapshotRow) return failure('VALIDATION_INFRASTRUCTURE_FAILED');

      let snapshot: ValidationSnapshotDataV2;
      try {
        snapshot = decodeSnapshotRow(snapshotRow);
      } catch {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }
      if (!validationExecutionReportMatchesLineage(report, {
        validationRunId: activeRun.validationRunId,
        snapshotId: activeRun.snapshotId,
        draftId: snapshot.draftId,
        revision: snapshot.revision,
        sourceDraftHash: snapshot.sourceDraftHash,
        snapshotHash: snapshotRow.snapshotHash,
        catalogHash: snapshot.catalogHash,
        rulesetVersion: activeRun.rulesetVersion,
      })) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }
      if (
        report.status === 'failed'
        && report.failure.code === 'workflow_start_failed'
      ) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }

      const completed = report.status === 'completed';
      const counts = completed ? report.summary : null;
      const passing = completed && report.summary.gate === 'passed';
      let candidate: ReturnType<typeof verifyEncodedSubmissionContent> = null;
      if (passing) {
        const projection = encodeValidatedSnapshotSubmissionCandidate({
          validationRunId: activeRun.validationRunId,
          snapshotId: activeRun.snapshotId,
          snapshotHash: snapshotRow.snapshotHash,
          rulesetVersion: activeRun.rulesetVersion,
          snapshot,
          report,
        });
        if (!projection.success || record.submissionCandidate === null) {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        candidate = verifySubmissionCandidateProjection(
          record.submissionCandidate,
          projection,
        );
        if (candidate === null) {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
      } else if (record.submissionCandidate !== null) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }

      const [updated] = await transaction.update(workshopValidationRuns).set({
        status: report.status,
        reportEnvelope: encodedReport.envelope,
        reportHash: encodedReport.reportHash,
        errorCount: counts?.errorCount ?? null,
        warningCount: counts?.warningCount ?? null,
        infoCount: counts?.infoCount ?? null,
        submissionCandidateEnvelope: candidate?.encoded.envelope ?? null,
        submissionContentHash: candidate?.encoded.contentHash ?? null,
        submissionPayloadBytes: candidate?.encoded.payloadBytes ?? null,
        claimExpiresAt: null,
        completedAt: sql`statement_timestamp()`,
        updatedAt: sql`statement_timestamp()`,
      }).where(and(
        eq(
          workshopValidationRuns.validationRunId,
          record.claim.validationRunId,
        ),
        eq(workshopValidationRuns.status, 'running'),
        eq(
          workshopValidationRuns.workflowRunId,
          record.claim.workflowRunId,
        ),
        eq(workshopValidationRuns.claimToken, record.claim.claimToken),
        eq(
          workshopValidationRuns.claimGeneration,
          record.claim.claimGeneration,
        ),
        gt(workshopValidationRuns.claimExpiresAt, sql`statement_timestamp()`),
      )).returning();
      if (!updated) return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      const persisted = await decodePersistedRun(transaction, updated);
      return persisted
        ? success(persisted)
        : failure('VALIDATION_INFRASTRUCTURE_FAILED');
    },

    readRun: readDrizzleValidationRun,

    async beginSubmission(transaction, record) {
      const [lookup] = await transaction.select({
        packageRecordId: workshopPackages.packageRecordId,
        workItemId: workshopPackageVersionWorkflows.workItemId,
      }).from(workshopAuthoringDrafts).innerJoin(
        workshopPackageVersionWorkflows,
        eq(
          workshopPackageVersionWorkflows.workItemId,
          workshopAuthoringDrafts.workItemId,
        ),
      ).innerJoin(
        workshopPackages,
        eq(
          workshopPackages.packageRecordId,
          workshopPackageVersionWorkflows.packageRecordId,
        ),
      ).where(eq(workshopAuthoringDrafts.draftId, record.draftId));
      if (!lookup) return failure('DRAFT_NOT_FOUND');

      const [packageRow] = await transaction.select({
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        packageType: workshopPackages.type,
        ownerProfileId: workshopPackages.ownerProfileId,
      }).from(workshopPackages).where(and(
        eq(workshopPackages.packageRecordId, lookup.packageRecordId),
        isNull(workshopPackages.deletedAt),
      )).for('update');
      if (
        !packageRow?.packageId
        || !hasWorkshopPackageMutationCapability(
          record.actor,
          packageRow.packageType,
          packageRow.ownerProfileId,
          'submit_owned_mod',
        )
      ) {
        return failure('DRAFT_NOT_FOUND');
      }

      const usageLedgers = await lockUsageLedgers(
        transaction,
        packageRow.packageRecordId,
        packageRow.packageType === 'mod' ? [record.actor.profileId] : [],
      );
      if (usageLedgers === null) return failure('SUBMISSION_CONFLICT');

      const [workflow] = await transaction.select({
        workItemId: workshopPackageVersionWorkflows.workItemId,
        status: workshopPackageVersionWorkflows.status,
        baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
      }).from(workshopPackageVersionWorkflows).where(and(
        eq(workshopPackageVersionWorkflows.workItemId, lookup.workItemId),
        eq(
          workshopPackageVersionWorkflows.packageRecordId,
          packageRow.packageRecordId,
        ),
      )).for('update');
      if (!workflow) return failure('DRAFT_NOT_FOUND');
      const [draft] = await transaction.select({
        revision: workshopAuthoringDrafts.revision,
        contentHash: workshopAuthoringDrafts.contentHash,
        payloadBytes: workshopAuthoringDrafts.payloadBytes,
        frozenAt: workshopAuthoringDrafts.frozenAt,
      }).from(workshopAuthoringDrafts).where(and(
        eq(workshopAuthoringDrafts.draftId, record.draftId),
        eq(workshopAuthoringDrafts.workItemId, workflow.workItemId),
      )).for('update');
      if (!draft) return failure('DRAFT_NOT_FOUND');
      if (draft.revision !== record.expectedRevision) {
        return failure('DRAFT_REVISION_CONFLICT');
      }

      const [existingSubmission] = await transaction.select().from(
        workshopSubmissions,
      ).where(eq(workshopSubmissions.workItemId, workflow.workItemId));
      if (existingSubmission) {
        const replay = await projectSubmittedVersion(
          transaction,
          existingSubmission,
          false,
        );
        return workflow.status === 'awaiting_review'
          && draft.frozenAt !== null
          && replay !== null
          ? success({ kind: 'replay' as const, submission: replay })
          : failure('SUBMISSION_CONFLICT');
      }
      if (workflow.status !== 'draft' || draft.frozenAt !== null) {
        return failure('DRAFT_NOT_EDITABLE');
      }

      const target: LockedSubmissionTarget = Object.freeze({
        actor: record.actor,
        packageRecordId: packageRow.packageRecordId,
        packageId: packageRow.packageId,
        packageType: packageRow.packageType,
        ownerProfileId: packageRow.ownerProfileId,
        workItemId: workflow.workItemId,
        draftId: record.draftId,
        revision: draft.revision,
        sourceDraftHash: draft.contentHash,
        sourceDraftPayloadBytes: draft.payloadBytes,
        prelockedUsageProfileIds: usageLedgers.map(({ profileId }) => profileId),
      });
      const value: BeginValidationSubmissionResult = {
        kind: 'locked',
        target,
      };
      return success(value);
    },

    async loadSubmissionCandidate(transaction, record) {
      const candidates = await transaction.select({
        run: workshopValidationRuns,
        snapshotEnvelope: workshopValidationSnapshots.contentEnvelope,
        snapshotPayloadBytes: workshopValidationSnapshots.payloadBytes,
        snapshotHash: workshopValidationSnapshots.snapshotHash,
        snapshotPackageRecordId: workshopValidationSnapshots.packageRecordId,
        snapshotWorkItemId: workshopValidationSnapshots.workItemId,
        snapshotDraftId: workshopValidationSnapshots.draftId,
        snapshotRevision: workshopValidationSnapshots.revision,
        snapshotSourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
      }).from(workshopValidationRuns).innerJoin(
        workshopValidationSnapshots,
        eq(
          workshopValidationSnapshots.snapshotId,
          workshopValidationRuns.snapshotId,
        ),
      ).where(and(
        eq(workshopValidationSnapshots.draftId, record.target.draftId),
        eq(workshopValidationSnapshots.revision, record.target.revision),
        eq(
          workshopValidationRuns.rulesetVersion,
          record.registry.rulesetVersion,
        ),
      )).orderBy(desc(workshopValidationRuns.createdAt));

      for (const candidateRow of candidates) {
        const run = candidateRow.run;
        let snapshot: ValidationSnapshotDataV2;
        try {
          snapshot = decodeSnapshotRow({
            contentEnvelope: candidateRow.snapshotEnvelope,
            payloadBytes: candidateRow.snapshotPayloadBytes,
            snapshotHash: candidateRow.snapshotHash,
            packageRecordId: candidateRow.snapshotPackageRecordId,
            workItemId: candidateRow.snapshotWorkItemId,
            draftId: candidateRow.snapshotDraftId,
            revision: candidateRow.snapshotRevision,
            sourceDraftHash: candidateRow.snapshotSourceDraftHash,
          });
        } catch {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        if (
          snapshot.sourceDraftHash !== record.target.sourceDraftHash
          || snapshot.catalogHash !== record.catalogHash
        ) {
          continue;
        }
        if (run.status !== 'completed' || run.reportEnvelope === null) {
          return failure('VALIDATION_RUN_STALE');
        }
        let report: ValidationExecutionReportDataV1;
        try {
          if (run.reportHash === null) {
            return failure('VALIDATION_INFRASTRUCTURE_FAILED');
          }
          report = decodeValidationExecutionReport(
            run.reportEnvelope,
            run.reportHash,
          ).envelope.data;
        } catch {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        if (
          report.status !== 'completed'
          || !validationExecutionReportMatchesLineage(report, {
            validationRunId: run.validationRunId,
            snapshotId: run.snapshotId,
            draftId: snapshot.draftId,
            revision: snapshot.revision,
            sourceDraftHash: snapshot.sourceDraftHash,
            snapshotHash: candidateRow.snapshotHash,
            catalogHash: snapshot.catalogHash,
            rulesetVersion: run.rulesetVersion,
          })
          || !validationReportMatchesPersistedCounts(report, run)
        ) {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        if (report.summary.gate !== 'passed') return failure('VALIDATION_BLOCKED');
        if (
          run.submissionCandidateEnvelope === null
          || run.submissionContentHash === null
          || run.submissionPayloadBytes === null
        ) {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        const projection = encodeValidatedSnapshotSubmissionCandidate({
          validationRunId: run.validationRunId,
          snapshotId: run.snapshotId,
          snapshotHash: candidateRow.snapshotHash,
          rulesetVersion: run.rulesetVersion,
          snapshot,
          report,
        });
        if (!projection.success) {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        const content: EncodedSubmissionContent = Object.freeze({
          envelope: run.submissionCandidateEnvelope,
          contentHash: run.submissionContentHash,
          payloadBytes: run.submissionPayloadBytes,
          assetIds: projection.assetIds,
        });
        if (verifySubmissionCandidateProjection(content, projection) === null) {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        const value: ValidationSubmissionCandidate = Object.freeze({
          target: record.target,
          validationRunId: run.validationRunId,
          snapshotId: run.snapshotId,
          snapshotHash: candidateRow.snapshotHash,
          snapshot,
          rulesetVersion: run.rulesetVersion,
          reportHash: run.reportHash,
          report,
          content,
        });
        return success(value);
      }
      return failure('VALIDATION_RUN_STALE');
    },

    async promoteSubmission(transaction, record) {
      if (
        record.actor.profileId !== record.target.actor.profileId
        || record.candidate.target !== record.target
        || !sameTarget(record.target, {
          packageRecordId: record.candidate.snapshot.packageRecordId,
          packageId: record.candidate.snapshot.packageId,
          workItemId: record.candidate.snapshot.workItemId,
          draftId: record.candidate.snapshot.draftId,
          revision: record.candidate.snapshot.revision,
          contentHash: record.candidate.snapshot.sourceDraftHash,
          payloadBytes: record.target.sourceDraftPayloadBytes,
        })
      ) {
        return failure('SUBMISSION_CONFLICT');
      }
      const verifiedContent = verifyEncodedSubmissionContent(record.content);
      if (
        !verifiedContent
        || !exactCanonicalValue(record.content, record.candidate.content)
      ) {
        return failure('SUBMISSION_CONFLICT');
      }

      const [packageRow] = await transaction.select({
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        packageType: workshopPackages.type,
        ownerProfileId: workshopPackages.ownerProfileId,
      }).from(workshopPackages).where(and(
        eq(workshopPackages.packageRecordId, record.target.packageRecordId),
        isNull(workshopPackages.deletedAt),
      )).for('update');
      if (
        !packageRow?.packageId
        || packageRow.packageId !== record.target.packageId
        || packageRow.packageType !== record.target.packageType
        || packageRow.ownerProfileId !== record.target.ownerProfileId
        || !hasWorkshopPackageMutationCapability(
          record.actor,
          packageRow.packageType,
          packageRow.ownerProfileId,
          'submit_owned_mod',
        )
      ) {
        return failure('DRAFT_NOT_FOUND');
      }

      const usageLedgers = await lockUsageLedgers(
        transaction,
        packageRow.packageRecordId,
        packageRow.packageType === 'mod' ? [record.actor.profileId] : [],
      );
      if (
        usageLedgers === null
        || usageLedgers.length !== record.target.prelockedUsageProfileIds.length
        || usageLedgers.some(
          ({ profileId }, index) => profileId !== record.target.prelockedUsageProfileIds[index],
        )
      ) {
        return failure('SUBMISSION_CONFLICT');
      }

      const [workflow] = await transaction.select({
        workItemId: workshopPackageVersionWorkflows.workItemId,
        status: workshopPackageVersionWorkflows.status,
        baseReleaseId: workshopPackageVersionWorkflows.baseReleaseId,
      }).from(workshopPackageVersionWorkflows).where(and(
        eq(
          workshopPackageVersionWorkflows.workItemId,
          record.target.workItemId,
        ),
        eq(
          workshopPackageVersionWorkflows.packageRecordId,
          packageRow.packageRecordId,
        ),
      )).for('update');
      const [draft] = await transaction.select({
        revision: workshopAuthoringDrafts.revision,
        contentHash: workshopAuthoringDrafts.contentHash,
        payloadBytes: workshopAuthoringDrafts.payloadBytes,
        frozenAt: workshopAuthoringDrafts.frozenAt,
      }).from(workshopAuthoringDrafts).where(and(
        eq(workshopAuthoringDrafts.draftId, record.target.draftId),
        eq(workshopAuthoringDrafts.workItemId, record.target.workItemId),
      )).for('update');
      const [allocation] = await transaction.select({
        workItemId: workshopUnpublishedQuotaAllocations.workItemId,
        contentOwnerProfileId: workshopUnpublishedQuotaAllocations.contentOwnerProfileId,
        contentBytes: workshopUnpublishedQuotaAllocations.contentBytes,
      }).from(workshopUnpublishedQuotaAllocations).where(eq(
        workshopUnpublishedQuotaAllocations.packageRecordId,
        packageRow.packageRecordId,
      )).for('update');
      if (!workflow || !draft || !allocation) return failure('DRAFT_NOT_FOUND');

      const [existingSubmission] = await transaction.select().from(
        workshopSubmissions,
      ).where(eq(workshopSubmissions.workItemId, record.target.workItemId));
      if (existingSubmission) {
        const replay = await projectSubmittedVersion(
          transaction,
          existingSubmission,
          false,
        );
        return workflow.status === 'awaiting_review'
          && draft.frozenAt !== null
          && allocation.workItemId === workflow.workItemId
          && allocation.contentOwnerProfileId === (packageRow.packageType === 'mod'
            ? record.actor.profileId
            : null)
          && allocation.contentBytes === (packageRow.packageType === 'mod'
            ? record.content.payloadBytes
            : 0)
          && replay !== null
          ? success(Object.freeze({
              submission: replay,
              cleanupOutboxIds: Object.freeze([]),
            }))
          : failure('SUBMISSION_CONFLICT');
      }
      if (
        workflow.status !== 'draft'
        || allocation.workItemId !== workflow.workItemId
        || allocation.contentBytes !== (packageRow.packageType === 'mod'
          ? draft.payloadBytes
          : 0)
        || allocation.contentOwnerProfileId !== (packageRow.packageType === 'mod'
          ? record.actor.profileId
          : null)
        || workflow.baseReleaseId
          !== (record.candidate.snapshot.baseRelease?.releaseId ?? null)
        || draft.frozenAt !== null
        || !sameTarget(record.target, {
          packageRecordId: packageRow.packageRecordId,
          packageId: packageRow.packageId,
          workItemId: workflow.workItemId,
          draftId: record.target.draftId,
          revision: draft.revision,
          contentHash: draft.contentHash,
          payloadBytes: draft.payloadBytes,
        })
      ) {
        return failure('DRAFT_REVISION_CONFLICT');
      }

      const submissionContentBytes = packageRow.packageType === 'mod'
        ? record.content.payloadBytes
        : 0;
      if (packageRow.packageType === 'mod') {
        const contentUsage = usageLedgers.find(
          ({ profileId }) => profileId === record.actor.profileId,
        );
        if (!contentUsage) return failure('SUBMISSION_CONFLICT');
        const nextUnpublishedContentBytes = contentUsage.unpublishedContentBytes
          - allocation.contentBytes
          + submissionContentBytes;
        if (nextUnpublishedContentBytes < 0) {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        if (nextUnpublishedContentBytes > WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES) {
          return failure('MUTABLE_DRAFT_QUOTA_EXCEEDED');
        }
      }

      const assetIds = record.content.assetIds;
      const privateAssetIds: string[] = [];
      const inheritedAssetSources: Record<string, ValidationAssetSourceV1> = {};
      for (const assetId of assetIds) {
        const frozenSource = record.candidate.snapshot.assetSources[assetId];
        const contentAsset = verifiedContent.content.assets[assetId];
        if (
          !frozenSource
          || !contentAsset
          || !exactCanonicalValue(contentAsset.source, frozenSource)
        ) {
          return failure('SOURCE_BINDING_INVALID');
        }
        if (frozenSource.kind === 'draft_private') {
          privateAssetIds.push(assetId);
        } else {
          inheritedAssetSources[assetId] = frozenSource;
        }
      }

      if (record.candidate.snapshot.baseRelease === null) {
        if (Object.keys(inheritedAssetSources).length > 0) {
          return failure('SOURCE_BINDING_INVALID');
        }
      } else {
        const inherited = await loadInheritedReleaseValidationProjection(
          transaction,
          {
            baseReleaseId: record.candidate.snapshot.baseRelease.releaseId,
            packageRecordId: packageRow.packageRecordId,
            packageId: packageRow.packageId,
            packageType: packageRow.packageType,
            blobEnvironment: options.blobEnvironment,
            draftAssets: record.candidate.snapshot.draft.data.assets,
          },
          options.releaseAuthoringSnapshotDecoder,
        );
        if (
          !inherited
          || !exactCanonicalValue(
            inherited.baseRelease,
            record.candidate.snapshot.baseRelease,
          )
        ) {
          return failure('SOURCE_BINDING_INVALID');
        }
        const usedInheritedSources = Object.fromEntries(
          Object.keys(inheritedAssetSources).map((assetId) => [
            assetId,
            inherited.assetSources[assetId],
          ]),
        );
        if (!exactCanonicalValue(usedInheritedSources, inheritedAssetSources)) {
          return failure('SOURCE_BINDING_INVALID');
        }
      }

      const sourceRows = privateAssetIds.length === 0 ? [] : await transaction.select({
        snapshotId: workshopValidationSnapshotPrivateImageSources.snapshotId,
        packageRecordId: workshopValidationSnapshotPrivateImageSources.packageRecordId,
        assetId: workshopValidationSnapshotPrivateImageSources.assetId,
        privateObjectId: workshopValidationSnapshotPrivateImageSources.privateObjectId,
        blobId: workshopValidationSnapshotPrivateImageSources.blobId,
        environment: workshopPrivateImageObjects.environment,
        state: workshopPrivateImageObjects.state,
        ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
        sha256: workshopPrivateImageObjects.sha256,
        mimeType: workshopPrivateImageObjects.mimeType,
        normalizerVersion: workshopPrivateImageObjects.normalizerVersion,
        width: workshopPrivateImageObjects.width,
        height: workshopPrivateImageObjects.height,
        byteLength: workshopPrivateImageObjects.byteLength,
        quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
      }).from(workshopValidationSnapshotPrivateImageSources).innerJoin(
        workshopPrivateImageObjects,
        eq(
          workshopPrivateImageObjects.privateObjectId,
          workshopValidationSnapshotPrivateImageSources.privateObjectId,
        ),
      ).where(and(
        eq(
          workshopValidationSnapshotPrivateImageSources.snapshotId,
          record.candidate.snapshotId,
        ),
        inArray(
          workshopValidationSnapshotPrivateImageSources.assetId,
          privateAssetIds.map((assetId) => assetId.slice('asset_'.length)),
        ),
      )).orderBy(asc(workshopValidationSnapshotPrivateImageSources.assetId))
        .for('update', { of: workshopPrivateImageObjects });
      if (sourceRows.length !== privateAssetIds.length) {
        return failure('SOURCE_BINDING_INVALID');
      }
      const privateAssetIdSet = new Set(privateAssetIds);
      for (const sourceRow of sourceRows) {
        const assetId = `asset_${sourceRow.assetId}`;
        const asset = verifiedContent.content.assets[assetId];
        const frozenSource = record.candidate.snapshot.assetSources[assetId];
        if (
          !asset
          || asset.source.kind !== 'draft_private'
          || frozenSource?.kind !== 'draft_private'
          || !privateAssetIdSet.has(assetId)
          || asset.source.environment !== options.blobEnvironment
          || asset.source.privateObjectId !== sourceRow.privateObjectId
          || asset.blobId !== sourceRow.blobId
          || !exactCanonicalValue(asset.source, frozenSource)
          || sourceRow.environment !== options.blobEnvironment
          || sourceRow.state !== 'active'
          || sourceRow.sha256 !== frozenSource.sha256
          || sourceRow.mimeType !== frozenSource.mimeType
          || sourceRow.normalizerVersion !== frozenSource.normalizerVersion
          || sourceRow.width !== frozenSource.width
          || sourceRow.height !== frozenSource.height
          || sourceRow.byteLength !== frozenSource.byteLength
          || sourceRow.quotaReleasedAt !== null
          || sourceRow.packageRecordId !== packageRow.packageRecordId
          || (
            packageRow.packageType === 'mod'
            && sourceRow.ownerProfileId !== record.actor.profileId
          )
        ) {
          return failure('SOURCE_BINDING_INVALID');
        }
      }

      const [inserted] = await transaction.insert(workshopSubmissions).values({
        submissionId: record.submissionId,
        packageRecordId: packageRow.packageRecordId,
        packageId: packageRow.packageId,
        workItemId: record.target.workItemId,
        validationRunId: record.candidate.validationRunId,
        contentHash: record.content.contentHash,
        reviewQueueSummaryEnvelope: encodeSubmissionReviewQueueSummary(
          verifiedContent.content,
        ).envelope,
        version: verifiedContent.content.package.version,
        submittedByProfileId: record.actor.profileId,
      }).returning();
      if (!inserted) return failure('SUBMISSION_CONFLICT');

      const [updatedAllocation] = await transaction.update(
        workshopUnpublishedQuotaAllocations,
      ).set({
        contentBytes: submissionContentBytes,
        updatedAt: sql`statement_timestamp()`,
      }).where(and(
        eq(
          workshopUnpublishedQuotaAllocations.packageRecordId,
          packageRow.packageRecordId,
        ),
        eq(workshopUnpublishedQuotaAllocations.workItemId, workflow.workItemId),
      )).returning({
        packageRecordId: workshopUnpublishedQuotaAllocations.packageRecordId,
      });
      if (!updatedAllocation) return failure('SUBMISSION_CONFLICT');

      if (sourceRows.length > 0) {
        await transaction.insert(workshopSubmissionPrivateImageReferences).values(
          sourceRows.map((sourceRow) => ({
            submissionId: inserted.submissionId,
            assetId: sourceRow.assetId,
            privateObjectId: sourceRow.privateObjectId,
            blobId: sourceRow.blobId,
          })),
        );
      }
      const draftPrivateObjectIds = [...new Set((await transaction.select({
        privateObjectId: workshopPrivateImageObjects.privateObjectId,
      }).from(workshopDraftPrivateImageReferences).innerJoin(
        workshopPrivateImageObjects,
        eq(
          workshopPrivateImageObjects.privateObjectId,
          workshopDraftPrivateImageReferences.privateObjectId,
        ),
      ).where(eq(
        workshopDraftPrivateImageReferences.draftId,
        record.target.draftId,
      )).orderBy(asc(workshopPrivateImageObjects.privateObjectId))
        .for('update', { of: workshopPrivateImageObjects })).map(
        ({ privateObjectId }) => privateObjectId,
      ))];
      await transaction.delete(workshopDraftPrivateImageReferences).where(eq(
        workshopDraftPrivateImageReferences.draftId,
        record.target.draftId,
      ));
      const finalPrivateObjects = draftPrivateObjectIds.length === 0
        ? []
        : await transaction.select({
            privateObjectId: workshopPrivateImageObjects.privateObjectId,
            state: workshopPrivateImageObjects.state,
            referenceCount: workshopPrivateImageObjects.referenceCount,
            unreferencedAt: workshopPrivateImageObjects.unreferencedAt,
          }).from(workshopPrivateImageObjects).where(inArray(
            workshopPrivateImageObjects.privateObjectId,
            draftPrivateObjectIds,
          )).orderBy(asc(workshopPrivateImageObjects.privateObjectId))
            .for('update');
      const cleanupOutboxIds: string[] = [];
      for (const object of finalPrivateObjects) {
        if (
          object.state !== 'active'
          || object.referenceCount !== 0
          || object.unreferencedAt === null
        ) continue;
        const pendingDelete = await transitionDisposablePrivateImageToPendingDelete(
          transaction,
          object.privateObjectId,
          object.unreferencedAt,
        );
        if (!pendingDelete) {
          throw new Error('Submitted Draft private image could not enter GC');
        }
        const scheduled = await scheduleAssetGcCleanup(transaction, {
          outboxId: uuidV7(),
          privateObjectId: pendingDelete.privateObjectId,
          availableAt: pendingDelete.pendingDeleteAt,
        });
        if (scheduled.created) cleanupOutboxIds.push(scheduled.outboxId);
      }

      const [frozen] = await transaction.update(workshopAuthoringDrafts).set({
        frozenAt: sql`statement_timestamp()`,
      }).where(and(
        eq(workshopAuthoringDrafts.draftId, record.target.draftId),
        eq(workshopAuthoringDrafts.revision, record.target.revision),
        eq(workshopAuthoringDrafts.contentHash, record.target.sourceDraftHash),
        isNull(workshopAuthoringDrafts.frozenAt),
      )).returning({ draftId: workshopAuthoringDrafts.draftId });
      if (!frozen) return failure('DRAFT_REVISION_CONFLICT');

      const [awaitingReview] = await transaction.update(
        workshopPackageVersionWorkflows,
      ).set({
        status: 'awaiting_review',
        updatedAt: sql`statement_timestamp()`,
      }).where(and(
        eq(
          workshopPackageVersionWorkflows.workItemId,
          record.target.workItemId,
        ),
        eq(workshopPackageVersionWorkflows.status, 'draft'),
      )).returning({ workItemId: workshopPackageVersionWorkflows.workItemId });
      if (!awaitingReview) return failure('SUBMISSION_CONFLICT');

      const projected = await projectSubmittedVersion(transaction, inserted, true);
      return projected
        ? success(Object.freeze({
            submission: projected,
            cleanupOutboxIds: Object.freeze(cleanupOutboxIds),
          }))
        : failure('VALIDATION_INFRASTRUCTURE_FAILED');
    },
  };
  return Object.freeze(persistence);
}
