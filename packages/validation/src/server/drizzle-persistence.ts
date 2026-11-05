import 'server-only';

import {
  insertFrozenEntryContentReferences,
  scheduleReleasedEntryContentObjects,
} from '@daoyuan/assets/server/drizzle-entry-content-references';
import { collectDraftEntryContentSources } from '@daoyuan/domain/mod-content/draft';

import { workshopImageNormalizerVersionSchema } from '@daoyuan/domain/assets';
import { hasWorkshopPackageMutationCapability } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import {
  validationExecutionReportMatchesLineage,
} from '@daoyuan/validation/domain';
import {
  type ValidationAssetSourceV1,
  type StoredValidationSnapshotData,
} from '@daoyuan/domain/submission/validation-snapshot';
import { hasLegacyEntryContentMarkers } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopValidationAdmissionWindows,
  workshopValidationRuns,
  workshopValidationSnapshotPrivateImageSources,
  workshopValidationSnapshotEntryContentReferences,
  workshopValidationSnapshots,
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
} from '@daoyuan/database/workshop/schema';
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

import {
  ValidationCanonicalError,
  assertValidationSnapshotIdentityMatchesRow,
  decodeValidationSnapshotIdentity,
  decodeValidationSnapshotWithLineage,
  encodeValidationExecutionReport,
  encodeValidationSnapshot,
  validationSnapshotIdentitySelection,
} from './canonical';
import { loadInheritedReleaseValidationProjection } from './drizzle-inherited-release-source';
import {
  decodePersistedValidationRun as decodePersistedRun,
  readDrizzleValidationRun,
  readValidationRunRow as readRunRow,
  validationRunColumns,
} from './drizzle-run-read';
import type {
  AdmittedValidationRunPreparation,
  ClaimedValidationRun,
  EncodedSubmissionContent,
  PreparedValidationRun,
  ValidationPersistenceResult,
  ValidationRunPreparationAdmissionInput,
  ValidationRunPreparationDecision,
  ValidationRunPreparationIdentity,
  WorkshopValidationPersistence,
} from './persistence';
import {
  encodeValidatedSnapshotSubmissionCandidate,
} from './submission-projection';
import {
  failure,
  success,
  type DrizzleWorkshopValidationPersistenceOptions,
} from './drizzle-persistence/shared';
import {
  beginSubmission,
  loadSubmissionCandidate,
  promoteSubmission,
} from './drizzle-persistence/submission';

export type { DrizzleWorkshopValidationPersistenceOptions };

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
  const decoded = await decodePersistedRun(transaction, run);
  if (!decoded.ok) return decoded;
  const persisted = decoded.value;
  if (
    persisted.catalogHash !== identity.catalogHash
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
    const releasedEntryContent = await transaction.selectDistinct({
      privateObjectId: workshopValidationSnapshotEntryContentReferences.privateObjectId,
    }).from(workshopValidationSnapshotEntryContentReferences).where(inArray(
      workshopValidationSnapshotEntryContentReferences.snapshotId,
      deleteSnapshotIds,
    ));
    await transaction.delete(workshopValidationSnapshots).where(inArray(
      workshopValidationSnapshots.snapshotId,
      deleteSnapshotIds,
    ));
    // Pruning a snapshot releases only its own bindings; an object another
    // owner still references keeps its count.
    await scheduleReleasedEntryContentObjects(
      transaction,
      releasedEntryContent.map(({ privateObjectId }) => privateObjectId),
    );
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
      let decodedDraft: Awaited<ReturnType<typeof options.readMaterializedDraft>>;
      try {
        decodedDraft = await options.readMaterializedDraft(transaction, draft);
      } catch (cause) {
        return failure('SOURCE_BINDING_INVALID', undefined, cause);
      }

      let baseRelease: StoredValidationSnapshotData['baseRelease'] = null;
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
            draftEntries: decodedDraft.data.entries,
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
            && reference.objectOwnerProfileId !== packageRow.ownerProfileId
          )
          || reference.environment !== options.blobEnvironment
          || reference.state !== 'active'
          || reference.mimeType !== 'image/webp'
          || reference.width === null
          || reference.height === null
          || reference.blurDataUrl === null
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
          ? failure('VALIDATION_INFRASTRUCTURE_FAILED', undefined, error)
          : failure('SOURCE_BINDING_INVALID', undefined, error);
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
        // The frozen Draft references are the evidence of the resources
        // validation reads; the snapshot retains them under its own lifetime.
        await insertFrozenEntryContentReferences(
          transaction,
          { kind: 'validation_snapshot', snapshotId },
          packageRow.packageRecordId,
          collectDraftEntryContentSources(decodedDraft.data),
        );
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
        if (reusableRow === undefined) return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        const reusableRun = await decodePersistedRun(transaction, reusableRow);
        return reusableRun.ok
          ? success({
              validationRunId: reusable.validationRunId,
              created: false,
              run: reusableRun.value,
            })
          : reusableRun;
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
      return preparedRun.ok
        ? success({
            validationRunId: record.validationRunId,
            created: true,
            run: preparedRun.value,
          })
        : preparedRun;
    },

    async claimRun(transaction, validationRunId, workflowRunId, claimToken) {
      const run = await readRunRow(transaction, validationRunId, true);
      if (!run) return failure('VALIDATION_RUN_NOT_FOUND');
      if (run.status === 'completed' || run.status === 'failed') {
        const settled = await decodePersistedRun(transaction, run);
        return settled.ok
          ? success({ kind: 'settled' as const, run: settled.value })
          : settled;
      }
      if (
        run.workflowRunId !== null
        && run.workflowRunId !== workflowRunId
      ) {
        const active = await decodePersistedRun(transaction, run);
        return active.ok
          ? success({
              kind: 'busy' as const,
              run: active.value,
              retryAfterSeconds: run.status === 'queued'
                ? 1
                : WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS + 1,
            })
          : active;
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
      let snapshot: StoredValidationSnapshotData;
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
      } catch (cause) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED', undefined, cause);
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
      }).where(conditions).returning(validationRunColumns);
      if (!claimed) {
        if (run.status === 'running') {
          const active = await decodePersistedRun(transaction, run);
          return active.ok
            ? success({
                kind: 'busy' as const,
                run: active.value,
                retryAfterSeconds: WORKSHOP_VALIDATION_CLAIM_LEASE_SECONDS + 1,
              })
            : active;
        }
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }

      const claimedRun = await decodePersistedRun(transaction, claimed);
      if (!claimedRun.ok) return claimedRun;
      const value: ClaimedValidationRun = Object.freeze({
        claim: Object.freeze({
          validationRunId,
          workflowRunId,
          claimToken,
          claimGeneration: claimed.claimGeneration,
        }),
        run: claimedRun.value,
        snapshotId: run.snapshotId,
        snapshotHash: snapshotRow.snapshotHash,
        rulesetVersion: run.rulesetVersion,
        snapshot,
        legacySnapshot: hasLegacyEntryContentMarkers(snapshotRow.contentEnvelope)
          ? { envelope: snapshotRow.contentEnvelope, sha256: snapshotRow.snapshotHash, payloadBytes: snapshotRow.payloadBytes }
          : null,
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
      const { claim, snapshot, snapshotId, snapshotHash } = record.execution;
      let report = record.report;
      const activeRun = await readRunRow(
        transaction,
        claim.validationRunId,
        true,
      );
      if (
        !activeRun
        || activeRun.snapshotId !== snapshotId
        || activeRun.status !== 'running'
        || activeRun.startedAt === null
        || activeRun.workflowRunId !== claim.workflowRunId
        || activeRun.claimToken !== claim.claimToken
        || activeRun.claimGeneration !== claim.claimGeneration
      ) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }
      const [snapshotRow] = await transaction.select({
        ...validationSnapshotIdentitySelection,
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
      if (!snapshotRow || snapshotRow.snapshotHash !== snapshotHash) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      }

      // claimRun verified the immutable stored body. Only its identity and the
      // current claim fence cross this transaction boundary. Reuse that body.
      try {
        assertValidationSnapshotIdentityMatchesRow(
          decodeValidationSnapshotIdentity(snapshotRow), snapshotRow,
        );
      } catch (cause) {
        return failure('VALIDATION_INFRASTRUCTURE_FAILED', undefined, cause);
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

      let candidate: EncodedSubmissionContent | null = null;
      if (report.status === 'completed' && report.summary.gate === 'passed') {
        const projection = encodeValidatedSnapshotSubmissionCandidate({
          validationRunId: activeRun.validationRunId,
          snapshotId,
          snapshotHash,
          rulesetVersion: activeRun.rulesetVersion,
          snapshot,
          report,
        });
        if (projection.success) {
          candidate = {
            envelope: projection.envelope,
            contentHash: projection.contentHash,
            payloadBytes: projection.payloadBytes,
            assetIds: projection.assetIds,
          };
        } else {
          report = {
            validationRunId: report.validationRunId,
            snapshotId: report.snapshotId,
            draftId: report.draftId,
            revision: report.revision,
            sourceDraftHash: report.sourceDraftHash,
            snapshotHash: report.snapshotHash,
            catalogHash: report.catalogHash,
            rulesetVersion: report.rulesetVersion,
            status: 'failed',
            failure: {
              code: 'ruleset_integrity_failed',
              message: 'The passing ruleset did not produce a strict submission candidate',
              retryable: false,
            },
          };
        }
      }
      const encodedReport = encodeValidationExecutionReport(report);
      const counts = report.status === 'completed' ? report.summary : null;

      const [updated] = await transaction.update(workshopValidationRuns).set({
        status: report.status,
        reportEnvelope: encodedReport.envelope,
        reportHash: encodedReport.reportHash,
        errorCount: counts?.errorCount ?? null,
        warningCount: counts?.warningCount ?? null,
        infoCount: counts?.infoCount ?? null,
        submissionCandidateEnvelope: candidate?.envelope ?? null,
        submissionContentHash: candidate?.contentHash ?? null,
        submissionPayloadBytes: candidate?.payloadBytes ?? null,
        claimExpiresAt: null,
        completedAt: sql`statement_timestamp()`,
        updatedAt: sql`statement_timestamp()`,
      }).where(and(
        eq(
          workshopValidationRuns.validationRunId,
          claim.validationRunId,
        ),
        eq(workshopValidationRuns.status, 'running'),
        eq(
          workshopValidationRuns.workflowRunId,
          claim.workflowRunId,
        ),
        eq(workshopValidationRuns.claimToken, claim.claimToken),
        eq(
          workshopValidationRuns.claimGeneration,
          claim.claimGeneration,
        ),
        gt(workshopValidationRuns.claimExpiresAt, sql`statement_timestamp()`),
      )).returning(validationRunColumns);
      if (!updated) return failure('VALIDATION_INFRASTRUCTURE_FAILED');
      return decodePersistedRun(transaction, updated);
    },

    readRun: readDrizzleValidationRun,

    beginSubmission,
    loadSubmissionCandidate,
    promoteSubmission: (transaction, record) => (
      promoteSubmission(options, transaction, record)
    ),
  };
  return Object.freeze(persistence);
}
