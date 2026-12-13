import 'server-only';

import {
  insertFrozenEntryContentReferences,
  scheduleReleasedEntryContentObjects,
} from '@daoyuan/assets/server/drizzle-entry-content-references';
import { collectDraftEntryContentSources } from '@daoyuan/domain/mod-content/draft';

import { normalizedPrivateImageMetadataSchemaV1 } from '@daoyuan/domain/assets';
import { hasWorkshopPackageMutationCapability } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  validationExecutionReportMatchesLineage,
} from '@daoyuan/validation/domain';
import {
  type ValidationAssetSourceV1,
  type StoredValidationSnapshotData,
} from '@daoyuan/domain/submission/validation-snapshot';
import { hasLegacyEntryContentMarkers } from '@daoyuan/domain/submission/legacy-entry-content-storage';
import {
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopPrivateImageObjects,
  workshopValidationRuns,
  workshopValidationSnapshotPrivateImageSources,
  workshopValidationSnapshotEntryContentReferences,
  workshopValidationSnapshots,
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
  notInArray,
  sql,
} from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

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
import type { ValidationDraftPort } from './draft-port';
import {
  decodePersistedValidationRun as decodePersistedRun,
  readDrizzleValidationRun,
  readValidationRunRow as readRunRow,
  validationRunColumns,
} from './drizzle-run-read';
import type {
  AdmittedValidationRunPreparation,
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

const readReusableValidationRunCandidate = Effect.fn('validation.read-reusable-validation-run-candidate')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: ValidationDraftPort,
  identity: ValidationRunPreparationAdmissionInput,
) {
  const draft = yield* awaitPort(drafts.readDraftState(transaction, identity.draftId));
  if (!draft || draft.revision !== identity.expectedRevision || draft.frozen) return null;
  const candidates = yield* awaitPort(transaction.select({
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
    eq(workshopValidationSnapshots.workItemId, draft.workItemId),
    eq(workshopValidationSnapshots.revision, identity.expectedRevision),
    eq(workshopValidationRuns.rulesetVersion, identity.rulesetVersion),
    inArray(workshopValidationRuns.status, ['queued', 'running', 'completed']),
    eq(workshopValidationSnapshots.sourceDraftHash, draft.contentHash),
    eq(workshopPackageVersionWorkflows.status, 'draft'),
    isNull(workshopPackages.deletedAt),
  )).orderBy(desc(workshopValidationRuns.createdAt)).limit(
    WORKSHOP_VALIDATION_MAX_RETAINED_SNAPSHOTS_PER_PROFILE,
  ));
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
});

const findExactReusableValidationRun = Effect.fn('validation.find-exact-reusable-validation-run')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: ValidationDraftPort,
  identity: ValidationRunPreparationIdentity & Readonly<{ catalogHash: string }>,
): Effect.fn.Return<ValidationPersistenceResult<PreparedValidationRun | null>, unknown> {
  const candidate = yield* readReusableValidationRunCandidate(
    transaction,
    drafts,
    identity,
  );
  if (candidate === null) return success(null);
  const run = yield* readRunRow(transaction, candidate.validationRunId);
  if (!run) return failure('VALIDATION_INFRASTRUCTURE_FAILED');
  const decoded = yield* decodePersistedRun(transaction, drafts, run);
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
});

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

const admitValidationPreparation = Effect.fn('validation.admit-validation-preparation')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: ValidationDraftPort,
  identity: ValidationRunPreparationAdmissionInput,
): Effect.fn.Return<ValidationPersistenceResult<ValidationRunPreparationDecision>, unknown> {
  const { actor } = identity;
  if (identity.catalogHash === undefined) {
    const candidate = yield* readReusableValidationRunCandidate(
      transaction,
      drafts,
      identity,
    );
    if (candidate !== null) {
      return success(Object.freeze({ kind: 'catalog_required' as const }));
    }
  } else {
    const reusable = yield* findExactReusableValidationRun(
      transaction,
      drafts,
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

  // Only snapshots of editable Drafts count toward the actor's retention.
  const retainedByDraft = yield* awaitPort(transaction.select({
    draftId: workshopValidationSnapshots.draftId,
    count: sql<number>`count(*)::integer`,
    payloadBytes: sql<number>`
      coalesce(sum(${workshopValidationSnapshots.payloadBytes}), 0)::double precision
    `,
  }).from(workshopValidationSnapshots)
    .where(eq(workshopValidationSnapshots.createdByProfileId, actor.profileId))
    .groupBy(workshopValidationSnapshots.draftId));
  const editableDraftIds = yield* awaitPort(drafts.readEditableDraftIds(
    transaction,
    retainedByDraft.map(({ draftId }) => draftId),
  ));
  let retainedCount = 0;
  let retainedBytes = 0;
  for (const retained of retainedByDraft) {
    if (!editableDraftIds.has(retained.draftId)) continue;
    retainedCount += retained.count;
    retainedBytes += retained.payloadBytes;
  }
  const aboveRetentionTarget = retainedCount >=
      WORKSHOP_VALIDATION_RETENTION_TARGET_SNAPSHOTS_PER_PROFILE
    || retainedBytes + WORKSHOP_VALIDATION_MAX_SNAPSHOT_BYTES >
      WORKSHOP_VALIDATION_RETENTION_TARGET_BYTES_PER_PROFILE;
  const retentionAge = sql.raw(
    `interval '${WORKSHOP_VALIDATION_RETENTION_DAYS} days'`,
  );
  const releasable = sql<boolean>`(
    not exists (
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
  // Runs and submissions start only under their Draft's lock, so pruning locks
  // the Drafts it prunes and skips those another transaction holds. This
  // Draft's package goes first, in the package -> Draft order its preparation
  // keeps, so these locks never precede a wait on that package.
  const located = yield* awaitPort(drafts.locateDraft(transaction, identity.draftId));
  if (located) {
    yield* awaitPort(transaction.select({ packageRecordId: workshopPackages.packageRecordId })
      .from(workshopPackages)
      .where(eq(workshopPackages.packageRecordId, located.packageRecordId))
      .for('update'));
  }
  // The next eligible snapshots in pruning order, passing over those scanned.
  const readEligibleSnapshots = (limit: number, scannedSnapshotIds: readonly string[]) => (
    transaction.select({
      snapshotId: workshopValidationSnapshots.snapshotId,
      draftId: workshopValidationSnapshots.draftId,
      payloadBytes: workshopValidationSnapshots.payloadBytes,
      expired: sql<boolean>`
        ${workshopValidationSnapshots.createdAt}
          <= statement_timestamp() - ${retentionAge}
      `,
    }).from(workshopValidationSnapshots).where(and(
      eq(workshopValidationSnapshots.createdByProfileId, actor.profileId),
      inArray(workshopValidationSnapshots.draftId, [...editableDraftIds]),
      scannedSnapshotIds.length === 0
        ? undefined
        : notInArray(workshopValidationSnapshots.snapshotId, [...scannedSnapshotIds]),
      releasable,
      aboveRetentionTarget
        ? undefined
        : lte(
            workshopValidationSnapshots.createdAt,
            sql`statement_timestamp() - ${retentionAge}`,
          ),
    )).orderBy(
      asc(workshopValidationSnapshots.createdAt),
      asc(workshopValidationSnapshots.snapshotId),
    ).limit(limit)
  );
  // The batch is the first eligible snapshots whose Draft this transaction
  // holds, as one skip-locked scan with the batch limit chose them: each
  // window reads only as many snapshots as the batch still lacks and tries
  // only their Drafts, so an uncontended admission reads one batch.
  const lockedDraftIds = new Set<string>();
  const scannedSnapshotIds: string[] = [];
  const candidates: Awaited<ReturnType<typeof readEligibleSnapshots>> = [];
  while (
    editableDraftIds.size > 0
    && candidates.length < WORKSHOP_VALIDATION_RETENTION_CLEANUP_BATCH_SIZE
  ) {
    const needed = WORKSHOP_VALIDATION_RETENTION_CLEANUP_BATCH_SIZE - candidates.length;
    const window = yield* awaitPort(readEligibleSnapshots(needed, scannedSnapshotIds));
    scannedSnapshotIds.push(...window.map(({ snapshotId }) => snapshotId));
    const unlocked = [...new Set(window.map(({ draftId }) => draftId))]
      .filter((draftId) => !lockedDraftIds.has(draftId));
    if (unlocked.length > 0) {
      for (const draftId of (yield* awaitPort(drafts.tryLockEditableDrafts(transaction, unlocked)))) {
        lockedDraftIds.add(draftId);
      }
    }
    candidates.push(...window.filter(({ draftId }) => lockedDraftIds.has(draftId)));
    if (window.length < needed) break;
  }

  const deleteSnapshotIds: string[] = [];
  let remainingCount = retainedCount;
  let remainingBytes = retainedBytes;
  for (const snapshot of candidates) {
    const aboveTarget = remainingCount >=
        WORKSHOP_VALIDATION_RETENTION_TARGET_SNAPSHOTS_PER_PROFILE
      || remainingBytes + WORKSHOP_VALIDATION_MAX_SNAPSHOT_BYTES >
        WORKSHOP_VALIDATION_RETENTION_TARGET_BYTES_PER_PROFILE;
    if (!snapshot.expired && !aboveTarget) break;
    deleteSnapshotIds.push(snapshot.snapshotId);
    remainingCount -= 1;
    remainingBytes -= snapshot.payloadBytes;
  }
  if (deleteSnapshotIds.length > 0) {
    const bindings = yield* awaitPort(transaction.select({
      snapshotId: workshopValidationSnapshotEntryContentReferences.snapshotId,
      privateObjectId: workshopValidationSnapshotEntryContentReferences.privateObjectId,
    }).from(workshopValidationSnapshotEntryContentReferences).where(inArray(
      workshopValidationSnapshotEntryContentReferences.snapshotId,
      deleteSnapshotIds,
    )));
    // A fresh statement under the Draft locks also sees runs and submissions
    // that committed before those locks were granted. The locked Drafts stay
    // editable until this transaction ends.
    const pruned = yield* awaitPort(transaction.delete(workshopValidationSnapshots).where(and(
      inArray(workshopValidationSnapshots.snapshotId, deleteSnapshotIds),
      releasable,
    )).returning({
      snapshotId: workshopValidationSnapshots.snapshotId,
      payloadBytes: workshopValidationSnapshots.payloadBytes,
    }));
    const prunedIds = new Set(pruned.map(({ snapshotId }) => snapshotId));
    for (const { payloadBytes } of pruned) {
      retainedCount -= 1;
      retainedBytes -= payloadBytes;
    }
    // Pruning a snapshot releases only its own bindings; an object another
    // owner still references keeps its count.
    yield* awaitPort(scheduleReleasedEntryContentObjects(transaction, [...new Set(bindings
      .filter(({ snapshotId }) => prunedIds.has(snapshotId))
      .map(({ privateObjectId }) => privateObjectId))]));
  }

  if (
    retainedCount >= WORKSHOP_VALIDATION_MAX_RETAINED_SNAPSHOTS_PER_PROFILE
    || retainedBytes + WORKSHOP_VALIDATION_MAX_SNAPSHOT_BYTES >
      WORKSHOP_VALIDATION_MAX_RETAINED_BYTES_PER_PROFILE
  ) {
    return failure('VALIDATION_SNAPSHOT_QUOTA_EXCEEDED');
  }

  return success(Object.freeze({
    kind: 'admitted' as const,
    actor: identity.actor,
    draftId: identity.draftId,
    expectedRevision: identity.expectedRevision,
    rulesetVersion: identity.rulesetVersion,
  }));
});

/** The Draft's private image references, ordered by asset, with the image objects they still find. */
const readDraftPrivateImageSources = Effect.fn('validation.read-draft-private-image-sources')(function* (
  transaction: WorkshopDatabaseTransaction,
  drafts: ValidationDraftPort,
  draftId: string,
) {
  const references = yield* awaitPort(drafts.readPrivateImageReferences(transaction, draftId));
  if (references.length === 0) return [];
  const objects = yield* awaitPort(transaction.select({
    privateObjectId: workshopPrivateImageObjects.privateObjectId,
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
  }).from(workshopPrivateImageObjects).where(inArray(
    workshopPrivateImageObjects.privateObjectId,
    [...new Set(references.map(({ privateObjectId }) => privateObjectId))],
  )));
  const objectsById = new Map(objects.map((object) => [object.privateObjectId, object]));
  return references.flatMap((reference) => {
    const object = objectsById.get(reference.privateObjectId);
    return object === undefined ? [] : [{ ...object, ...reference }];
  });
});

export function createDrizzleWorkshopValidationPersistence(
  options: DrizzleWorkshopValidationPersistenceOptions,
): WorkshopValidationPersistence<WorkshopDatabaseTransaction> {
  const persistence: WorkshopValidationPersistence<WorkshopDatabaseTransaction> = {
    admitRunPreparation: (transaction, identity) => runPromise((
      admitValidationPreparation(transaction, options.drafts, identity)
    )),

    prepareRun(transaction, record) {
      return runPromise(Effect.gen(function* () {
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
        const { drafts } = options;
        const located = yield* awaitPort(drafts.locateDraft(transaction, record.draftId));
        if (!located) return failure('DRAFT_NOT_FOUND');
        const packageRow = yield* awaitPort(drafts.lockDraftPackage(transaction, located));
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
        const locked = yield* awaitPort(drafts.lockDraftWorkItem(transaction, located, packageRow));
        if (!locked) return failure('DRAFT_NOT_FOUND');
        const { workflow, draft } = locked;
        if (workflow.status !== 'draft' || draft.frozen) {
          return failure('DRAFT_NOT_EDITABLE');
        }
        if (draft.revision !== record.expectedRevision) {
          return failure('DRAFT_REVISION_CONFLICT');
        }
        const draftRead = yield* Effect.result(portStep(() => drafts.readMaterializedDraft(transaction, record.draftId)));
        if (Result.isFailure(draftRead)) return failure('SOURCE_BINDING_INVALID', undefined, draftRead.failure);
        const decodedDraft = draftRead.success;

        let baseRelease: StoredValidationSnapshotData['baseRelease'] = null;
        let inheritedAssetSources: Readonly<Record<string, ValidationAssetSourceV1>> = {};
        if (workflow.baseReleaseId !== null) {
          const inherited = yield* loadInheritedReleaseValidationProjection(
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

        const privateReferences = yield* readDraftPrivateImageSources(
          transaction,
          drafts,
          record.draftId,
        );

        const draftAssets = decodedDraft.data.assets;
        const assetSources: Record<string, ValidationAssetSourceV1> = {
          ...inheritedAssetSources,
        };
        for (const reference of privateReferences) {
          const assetId = `asset_${reference.assetId}`;
          const draftAsset = draftAssets[assetId];
          // The stored object row is decoded once as a normalized image.
          const image = normalizedPrivateImageMetadataSchemaV1.safeParse({
            normalizerVersion: reference.normalizerVersion,
            blobId: reference.blobId,
            sha256: reference.sha256,
            mimeType: reference.mimeType,
            width: reference.width,
            height: reference.height,
            byteLength: reference.byteLength,
            blurDataURL: reference.blurDataUrl,
          });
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
            || !image.success
            || reference.quotaReleasedAt !== null
          ) {
            return failure('SOURCE_BINDING_INVALID');
          }
          assetSources[assetId] = {
            kind: 'draft_private',
            environment: reference.environment,
            privateObjectId: reference.privateObjectId,
            ...image.data,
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

        const [existingSnapshot] = yield* awaitPort(transaction.select({
          snapshotId: workshopValidationSnapshots.snapshotId,
        }).from(workshopValidationSnapshots).where(and(
          eq(workshopValidationSnapshots.draftId, record.draftId),
          eq(workshopValidationSnapshots.revision, draft.revision),
          eq(workshopValidationSnapshots.snapshotHash, encodedSnapshot.snapshotHash),
        )));
        const snapshotId = existingSnapshot?.snapshotId ?? record.snapshotId;
        if (!existingSnapshot) {
          yield* awaitPort(transaction.insert(workshopValidationSnapshots).values({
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
          }));
          // The frozen Draft references are the evidence of the resources
          // validation reads; the snapshot retains them under its own lifetime.
          yield* awaitPort(insertFrozenEntryContentReferences(
            transaction,
            { kind: 'validation_snapshot', snapshotId },
            packageRow.packageRecordId,
            collectDraftEntryContentSources(decodedDraft.data),
          ));
          if (privateReferences.length > 0) {
            yield* awaitPort(transaction.insert(workshopValidationSnapshotPrivateImageSources).values(
              privateReferences.map((reference) => ({
                snapshotId,
                packageRecordId: packageRow.packageRecordId,
                assetId: reference.assetId,
                privateObjectId: reference.privateObjectId,
                blobId: reference.blobId,
              })),
            ));
          }
        }

        const [reusable] = yield* awaitPort(transaction.select({
          validationRunId: workshopValidationRuns.validationRunId,
        }).from(workshopValidationRuns).where(and(
          eq(workshopValidationRuns.snapshotId, snapshotId),
          eq(
            workshopValidationRuns.rulesetVersion,
            record.registry.rulesetVersion,
          ),
          inArray(workshopValidationRuns.status, ['queued', 'running', 'completed']),
        )).orderBy(desc(workshopValidationRuns.createdAt)).limit(1));
        if (reusable) {
          const reusableRow = yield* readRunRow(
            transaction,
            reusable.validationRunId,
          );
          if (reusableRow === undefined) return failure('VALIDATION_INFRASTRUCTURE_FAILED');
          const reusableRun = yield* decodePersistedRun(transaction, options.drafts, reusableRow);
          return reusableRun.ok ? success({
                validationRunId: reusable.validationRunId,
                created: false,
                run: reusableRun.value,
              }) : reusableRun;
        }

        const [insertedRun] = yield* awaitPort(transaction.insert(workshopValidationRuns).values({
          validationRunId: record.validationRunId,
          snapshotId,
          rulesetVersion: record.registry.rulesetVersion,
          createdByProfileId: record.actor.profileId,
        }).returning());
        if (!insertedRun) return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        const preparedRun = yield* decodePersistedRun(transaction, options.drafts, insertedRun);
        return preparedRun.ok ? success({
              validationRunId: record.validationRunId,
              created: true,
              run: preparedRun.value,
            }) : preparedRun;
      }));
    },

    beginExecution(transaction, validationRunId) {
      return runPromise(Effect.gen(function* () {
        const run = yield* readRunRow(transaction, validationRunId, true);
        if (!run) return success({ kind: 'obsolete' as const });
        if (run.status === 'completed' || run.status === 'failed') {
          const settled = yield* decodePersistedRun(transaction, options.drafts, run);
          return settled.ok ? success({ kind: 'settled' as const, run: settled.value }) : settled;
        }
        const [snapshotRow] = yield* awaitPort(transaction.select({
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
        )));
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
            true,
          ).envelope.data;
        } catch (cause) {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED', undefined, cause);
        }

        if (run.status === 'queued') {
          const [started] = yield* awaitPort(transaction.update(workshopValidationRuns).set({
            status: 'running',
            startedAt: sql`statement_timestamp()`,
            updatedAt: sql`statement_timestamp()`,
          }).where(and(
            eq(workshopValidationRuns.validationRunId, validationRunId),
            eq(workshopValidationRuns.status, 'queued'),
            gt(workshopValidationRuns.deadlineAt, sql`statement_timestamp()`),
          )).returning({ validationRunId: workshopValidationRuns.validationRunId }));
          if (!started) return success({ kind: 'obsolete' as const });
        }

        return success({
          kind: 'active' as const,
          value: Object.freeze({
            validationRunId,
            snapshotId: run.snapshotId,
            snapshotHash: snapshotRow.snapshotHash,
            rulesetVersion: run.rulesetVersion,
            snapshot,
            legacySnapshot: hasLegacyEntryContentMarkers(snapshotRow.contentEnvelope)
              ? { envelope: snapshotRow.contentEnvelope, sha256: snapshotRow.snapshotHash, payloadBytes: snapshotRow.payloadBytes }
              : null,
            deadlineAt: run.deadlineAt,
          }),
        });
      }));
    },

    finalizeRun(transaction, record) {
      return runPromise(Effect.gen(function* () {
        const { validationRunId, snapshot, snapshotId, snapshotHash } = record.execution;
        let report = record.report;
        const activeRun = yield* readRunRow(transaction, validationRunId, true);
        if (!activeRun) return success(null);
        if (activeRun.status === 'completed' || activeRun.status === 'failed') {
          return yield* decodePersistedRun(transaction, options.drafts, activeRun);
        }
        if (activeRun.snapshotId !== snapshotId || activeRun.status !== 'running') {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }
        const [snapshotRow] = yield* awaitPort(transaction.select({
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
        )));
        if (!snapshotRow || snapshotRow.snapshotHash !== snapshotHash) {
          return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        }

        // beginExecution verified the immutable snapshot. Reuse it after
        // checking its identity against the current execution.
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

        const [updated] = yield* awaitPort(transaction.update(workshopValidationRuns).set({
          status: report.status,
          reportEnvelope: encodedReport.envelope,
          reportHash: encodedReport.reportHash,
          errorCount: counts?.errorCount ?? null,
          warningCount: counts?.warningCount ?? null,
          infoCount: counts?.infoCount ?? null,
          submissionCandidateEnvelope: candidate?.envelope ?? null,
          submissionContentHash: candidate?.contentHash ?? null,
          submissionPayloadBytes: candidate?.payloadBytes ?? null,
          completedAt: sql`statement_timestamp()`,
          updatedAt: sql`statement_timestamp()`,
        }).where(and(
          eq(workshopValidationRuns.validationRunId, validationRunId),
          eq(workshopValidationRuns.status, 'running'),
          report.status === 'completed'
            ? gt(workshopValidationRuns.deadlineAt, sql`statement_timestamp()`)
            : undefined,
        )).returning(validationRunColumns));
        if (!updated) return failure('VALIDATION_INFRASTRUCTURE_FAILED');
        return yield* decodePersistedRun(transaction, options.drafts, updated);
      }));
    },

    readRun: (transaction, record) => runPromise((
      readDrizzleValidationRun(transaction, options.drafts, record)
    )),

    beginSubmission: (transaction, record) => runPromise((
      beginSubmission(options, transaction, record)
    )),
    loadSubmissionCandidate: promiseFunction(loadSubmissionCandidate),
    promoteSubmission: (transaction, record) => runPromise((
      promoteSubmission(options, transaction, record)
    )),
  };
  return Object.freeze(persistence);
}
