import 'server-only';

import {
  deleteDraftAsset,
  deleteDraftCover,
  renameDraftAsset,
} from '@daoyuan/editor/domain/asset-mutations';
import {
  requireWorkshopAuthoringDraftSectionSizes,
} from '@daoyuan/editor/domain/section-size';
import {
  workshopPackageRecordIdSchema,
  type CreatedNextVersionDraft,
  type DeletedUnpublishedPackage,
} from '@daoyuan/editor/authoring/domain';
import { transitionDisposablePrivateImageToPendingDelete } from '@daoyuan/assets/server/private-image-gc-transition';
import { syncDraftEntryContentReferences } from '@daoyuan/assets/server/drizzle-entry-content-references';
import { collectDraftEntryContentSources } from '@daoyuan/domain/mod-content/draft';
import {
  packageVersionSchema,
  type AuthoringDraftSliceAddressV2,
  type ReadonlyAuthoringDraftData,
} from '@daoyuan/domain/mod-content';
import { encodeAuthoringDraftForStorage } from '@daoyuan/editor/drafts/draft-storage';
import { scheduleAssetGcCleanup, schedulePublicationCleanup } from '@daoyuan/database/workshop/cleanup-outbox';
import {
  readMaterializedAuthoringDraft,
} from '@daoyuan/editor/drafts/drizzle-draft-slices';
import {
  hasWorkshopPackageMutationCapability,
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
} from '@daoyuan/workshop-governance/identity/domain';
import type {
  CreateNextVersionDraftRecord,
  DeleteUnpublishedPackageRecord,
  MutateDraftAssetRecord,
  PersistedDeletedUnpublishedPackageMutation,
  PersistedDraftAssetMutation,
  PersistenceFailure,
  PersistenceResult,
  PrivateImageGcHandoff,
} from './persistence';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopPackageCreationIntents,
  workshopPackageReleaseAssetLineage,
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleases,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopPrivateImageObjects,
  workshopUnpublishedQuotaAllocations,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/workshop-governance/identity/server';
import {
  and,
  asc,
  eq,
  inArray,
  isNull,
} from 'drizzle-orm';
import semver from 'semver';
import { v7 as uuidV7 } from 'uuid';

import { applyDraftUpdate } from './drizzle-draft-write';
import { lockWorkshopPackageUsage } from './drizzle-package-usage-lock';
import {
  lockPublicationCleanupHandoff,
  persistPublicationCleanupHandoff,
} from './drizzle-publication-cleanup';
import {
  deleteRegistryCleanupLedger,
  lockRegistryCleanupHandoff,
  persistRegistryCleanupHandoff,
} from './drizzle-registry-cleanup';
import type { UnpublishedPackageDeletionParticipant } from './package-deletion-participant';
import { projectPackageReleaseSnapshotToDraft } from './release-draft';
import { lockAndReadWorkshopCreationReplay } from './drizzle-creation-replay';

const failure = (code: PersistenceFailure['code'], cause?: unknown): PersistenceFailure => ({
  ok: false, code, ...(cause === undefined ? {} : { cause }),
});

function assetMutationChangedSlices(
  current: ReadonlyAuthoringDraftData,
  proposed: ReadonlyAuthoringDraftData,
): readonly AuthoringDraftSliceAddressV2[] {
  const addresses: AuthoringDraftSliceAddressV2[] = [
    { kind: 'assets', itemKey: '' },
  ];
  if (current.readme !== proposed.readme) {
    addresses.push({ kind: 'readme', itemKey: '' });
  }
  for (const path of new Set([
    ...Object.keys(current.styles),
    ...Object.keys(proposed.styles),
  ])) {
    if (current.styles[path] !== proposed.styles[path]) {
      addresses.push({ kind: 'style', itemKey: path });
    }
  }
  for (const entryId of new Set([
    ...Object.keys(current.entries),
    ...Object.keys(proposed.entries),
  ])) {
    if (current.entries[entryId] !== proposed.entries[entryId]) {
      addresses.push({ kind: 'entry', itemKey: entryId });
    }
  }
  return Object.freeze(addresses);
}

export async function persistNextVersionDraft(
  transaction: WorkshopDatabaseTransaction,
  record: CreateNextVersionDraftRecord,
): Promise<PersistenceResult<CreatedNextVersionDraft>> {
  return transaction.transaction(async (savepoint) => {
    const replay = await lockAndReadWorkshopCreationReplay(
      savepoint,
      record.actor.profileId,
      record.clientRequestId,
    );
    if (replay) {
      if (replay.commandHash !== record.creationCommandHash) {
        return failure('CREATE_REQUEST_CONFLICT');
      }
      if (replay.disposition === 'discarded') return failure('PACKAGE_NOT_FOUND');
      if (replay.baseReleaseId === null || replay.baseVersion === null) {
        throw new Error('Workshop next-version creation replay has no release lineage');
      }
      if (
        replay.deletedAt !== null
        || !hasWorkshopPackageMutationCapability(
          record.actor,
          replay.packageType,
          replay.ownerProfileId,
          'edit_owned_mod',
        )
      ) {
        return failure('PACKAGE_NOT_FOUND');
      }
      return {
        ok: true as const,
        value: {
          packageRecordId: replay.packageRecordId,
          packageId: replay.packageId,
          workItemId: replay.workItemId,
          draftId: replay.draftId,
          revision: 0 as const,
          baseReleaseId: replay.baseReleaseId,
          baseVersion: packageVersionSchema.parse(replay.baseVersion),
        },
      };
    }
    /*
     * Publication finalization and permanent deletion use the package row as
     * their aggregate mutex. Taking the same lock before reading releases
     * makes "latest" stable and serializes creation of the sole active work item.
     */
    const [lockedPackage] = await savepoint
      .select({
        packageRecordId: workshopPackages.packageRecordId,
        packageId: workshopPackages.packageId,
        packageType: workshopPackages.type,
        ownerProfileId: workshopPackages.ownerProfileId,
        deletedAt: workshopPackages.deletedAt,
      })
      .from(workshopPackages)
      .where(eq(workshopPackages.packageRecordId, record.packageRecordId))
      .for('update');
    if (
      !lockedPackage
      || !lockedPackage.packageId
      || lockedPackage.deletedAt !== null
      || !hasWorkshopPackageMutationCapability(
        record.actor,
        lockedPackage.packageType,
        lockedPackage.ownerProfileId,
        'edit_owned_mod',
      )
    ) {
      return failure('PACKAGE_NOT_FOUND');
    }

    const [activeWorkflow] = await savepoint
      .select({ workItemId: workshopPackageVersionWorkflows.workItemId })
      .from(workshopPackageVersionWorkflows)
      .where(and(
        eq(workshopPackageVersionWorkflows.packageRecordId, record.packageRecordId),
        isNull(workshopPackageVersionWorkflows.completedAt),
      ))
      .limit(1);
    if (activeWorkflow) return failure('PACKAGE_WORKFLOW_ACTIVE');

    const releaseRows = await savepoint
      .select({
        releaseId: workshopPackageReleases.releaseId,
        submissionId: workshopPackageReleaseAuthoringSnapshots.sourceSubmissionId,
        version: workshopPackageReleases.version,
        environment: workshopPackageReleases.environment,
        contentHash: workshopPackageReleases.contentHash,
        authoringSnapshotHash: workshopPackageReleaseAuthoringSnapshots.snapshotHash,
      })
      .from(workshopPackageReleases)
      .innerJoin(
        workshopPackageReleaseAuthoringSnapshots,
        eq(
          workshopPackageReleaseAuthoringSnapshots.releaseId,
          workshopPackageReleases.releaseId,
        ),
      )
      .where(eq(workshopPackageReleases.packageRecordId, record.packageRecordId));
    if (releaseRows.length === 0) return failure('PACKAGE_RELEASE_NOT_FOUND');
    if (releaseRows.some(({ version }) => !packageVersionSchema.safeParse(version).success)) {
      return failure('PACKAGE_RELEASE_DATA_INVALID');
    }
    const release = [...releaseRows].sort((left, right) => (
      semver.rcompare(left.version, right.version)
    ))[0];
    if (!release) return failure('PACKAGE_RELEASE_DATA_INVALID');

    const [snapshot] = await savepoint
      .select({
        releaseId: workshopPackageReleaseAuthoringSnapshots.releaseId,
        packageRecordId: workshopPackageReleases.packageRecordId,
        sourceSubmissionId: workshopPackageReleaseAuthoringSnapshots.sourceSubmissionId,
        sourceContentHash: workshopPackageReleaseAuthoringSnapshots.sourceContentHash,
        snapshotEnvelope: workshopPackageReleaseAuthoringSnapshots.snapshotEnvelope,
        snapshotHash: workshopPackageReleaseAuthoringSnapshots.snapshotHash,
      })
      .from(workshopPackageReleaseAuthoringSnapshots)
      .innerJoin(
        workshopPackageReleases,
        eq(
          workshopPackageReleases.releaseId,
          workshopPackageReleaseAuthoringSnapshots.releaseId,
        ),
      )
      .where(and(
        eq(workshopPackageReleases.packageRecordId, record.packageRecordId),
        eq(workshopPackageReleaseAuthoringSnapshots.releaseId, release.releaseId),
      ))
      .limit(1);
    if (!snapshot) return failure('PACKAGE_RELEASE_DATA_INVALID');

    const releaseAssets = await savepoint
      .select({
        assetId: workshopPackageReleaseAssetLineage.assetId,
        label: workshopPackageReleaseAssetLineage.label,
        virtualPath: workshopPackageReleaseAssetLineage.virtualPath,
        blobId: workshopPackageReleaseAssetLineage.blobId,
        sha256: workshopPackageReleaseAssetLineage.sha256,
        normalizerVersion: workshopPackageReleaseAssetLineage.normalizerVersion,
        mimeType: workshopPackageReleaseAssetLineage.mimeType,
        width: workshopPackageReleaseAssetLineage.width,
        height: workshopPackageReleaseAssetLineage.height,
        byteLength: workshopPackageReleaseAssetLineage.byteLength,
      })
      .from(workshopPackageReleaseAssetLineage)
      .where(and(
        eq(workshopPackageReleaseAssetLineage.packageRecordId, record.packageRecordId),
        eq(workshopPackageReleaseAssetLineage.releaseId, release.releaseId),
      ));
    const projectedDraft = projectPackageReleaseSnapshotToDraft({
      packageRecordId: record.packageRecordId,
      packageId: lockedPackage.packageId,
      packageType: lockedPackage.packageType,
      release: { ...release, packageId: lockedPackage.packageId },
      snapshot,
      assets: releaseAssets,
    });
    if (!projectedDraft) return failure('PACKAGE_RELEASE_DATA_INVALID');
    try {
      requireWorkshopAuthoringDraftSectionSizes(projectedDraft);
    } catch (cause) {
      return failure('PACKAGE_RELEASE_DATA_INVALID', cause);
    }
    const encodedDraft = encodeAuthoringDraftForStorage(projectedDraft);

    if (lockedPackage.packageType === 'mod') {
      const usageByProfile = await lockWorkshopPackageUsage(
        savepoint,
        record.packageRecordId,
        lockedPackage.ownerProfileId === null ? [] : [lockedPackage.ownerProfileId],
      );
      const usage = lockedPackage.ownerProfileId === null
        ? undefined : usageByProfile?.get(lockedPackage.ownerProfileId);
      if (!usage) return failure('PROFILE_USAGE_NOT_FOUND');
      const unpublishedContentBytes = usage.unpublishedContentBytes
        + encodedDraft.payloadBytes;
      if (unpublishedContentBytes > WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES) {
        return failure('MUTABLE_DRAFT_QUOTA_EXCEEDED');
      }
    }

    await savepoint.insert(workshopPackageVersionWorkflows).values({
      workItemId: record.workItemId,
      packageRecordId: record.packageRecordId,
      baseReleaseId: release.releaseId,
      status: 'draft',
      createdByProfileId: record.actor.profileId,
    });
    await savepoint.insert(workshopAuthoringDrafts).values({
      draftId: record.draftId,
      workItemId: record.workItemId,
      revision: 0,
      contentEnvelope: encodedDraft.envelope,
      contentHash: encodedDraft.contentHash,
      payloadBytes: encodedDraft.payloadBytes,
      baseContentHash: encodedDraft.contentHash,
      basePayloadBytes: encodedDraft.payloadBytes,
      createdByProfileId: record.actor.profileId,
      updatedByProfileId: record.actor.profileId,
    });
    await savepoint.insert(workshopPackageCreationIntents).values({
      createdByProfileId: record.actor.profileId,
      clientRequestId: record.clientRequestId,
      commandHash: record.creationCommandHash,
      packageRecordId: record.packageRecordId,
      workItemId: record.workItemId,
    });
    await savepoint.insert(workshopUnpublishedQuotaAllocations).values({
      packageRecordId: record.packageRecordId,
      workItemId: record.workItemId,
      contentOwnerProfileId: lockedPackage.packageType === 'mod'
        ? lockedPackage.ownerProfileId
        : null,
      contentBytes: lockedPackage.packageType === 'mod'
        ? encodedDraft.payloadBytes
        : 0,
    });

    // The new Draft inherits the release's resource bindings by reference;
    // no content is fetched or uploaded.
    await syncDraftEntryContentReferences(savepoint, {
      draftId: record.draftId,
      packageRecordId: record.packageRecordId,
      before: new Map(),
      after: collectDraftEntryContentSources(projectedDraft),
    });
    const value: CreatedNextVersionDraft = {
      packageRecordId: record.packageRecordId,
      packageId: lockedPackage.packageId,
      workItemId: record.workItemId,
      draftId: record.draftId,
      revision: 0,
      baseReleaseId: release.releaseId,
      baseVersion: release.version,
    };
    return { ok: true as const, value };
  });
}

export async function persistDraftAssetMutation(
  transaction: WorkshopDatabaseTransaction,
  record: MutateDraftAssetRecord,
): Promise<PersistenceResult<PersistedDraftAssetMutation>> {
  const assetRecordId = record.assetId.slice('asset_'.length);
  let gcHandoffs: readonly Readonly<{
    privateObjectId: string;
    availableAt: Date;
  }>[] = Object.freeze([]);
  /*
   * Discover without a row lock so the shared Draft primitive can acquire the package and
   * every affected usage ledger before workflow, Draft, object and reference locks. The
   * locked reads below remain authoritative and reject any owner drift.
   */
  const [preliminaryReference] = await transaction
    .select({
      privateObjectId: workshopDraftPrivateImageReferences.privateObjectId,
      ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
    })
    .from(workshopDraftPrivateImageReferences)
    .innerJoin(
      workshopPrivateImageObjects,
      eq(
        workshopPrivateImageObjects.privateObjectId,
        workshopDraftPrivateImageReferences.privateObjectId,
      ),
    )
    .where(and(
      eq(workshopDraftPrivateImageReferences.draftId, record.draftId),
      eq(workshopDraftPrivateImageReferences.assetId, assetRecordId),
    ))
    .limit(1);

  const mutation = await applyDraftUpdate(transaction, {
    actor: record.actor,
    draftId: record.draftId,
    expectedRevision: record.expectedRevision,
    requiredPrivateUsageProfileIds: preliminaryReference
      ? [preliminaryReference.ownerProfileId]
      : [],
  }, async ({ transaction: readTransaction, lockedDraft }) => {
    const asset = lockedDraft.draft.assets[record.assetId];
    if (!asset) return failure('ASSET_NOT_FOUND');

    let lockedObject: Readonly<{
      privateObjectId: string;
      ownerProfileId: string;
      packageRecordId: string | null;
      state: string;
      quotaReleasedAt: Date | null;
    }> | undefined;
    if (preliminaryReference) {
      [lockedObject] = await readTransaction
        .select({
          privateObjectId: workshopPrivateImageObjects.privateObjectId,
          ownerProfileId: workshopPrivateImageObjects.ownerProfileId,
          packageRecordId: workshopPrivateImageObjects.packageRecordId,
          state: workshopPrivateImageObjects.state,
          quotaReleasedAt: workshopPrivateImageObjects.quotaReleasedAt,
        })
        .from(workshopPrivateImageObjects)
        .where(eq(
          workshopPrivateImageObjects.privateObjectId,
          preliminaryReference.privateObjectId,
        ))
        .for('update');
    }
    const [lockedReference] = await readTransaction
      .select({
        privateObjectId: workshopDraftPrivateImageReferences.privateObjectId,
        packageRecordId: workshopDraftPrivateImageReferences.packageRecordId,
      })
      .from(workshopDraftPrivateImageReferences)
      .where(and(
        eq(workshopDraftPrivateImageReferences.draftId, record.draftId),
        eq(workshopDraftPrivateImageReferences.assetId, assetRecordId),
      ))
      .for('update');

    if (
      (preliminaryReference === undefined) !== (lockedReference === undefined)
      || preliminaryReference?.privateObjectId !== lockedReference?.privateObjectId
      || preliminaryReference?.ownerProfileId !== lockedObject?.ownerProfileId
    ) {
      return failure('DRAFT_DATA_INVALID');
    }
    if (asset.source.kind === 'draft_private') {
      if (
        !lockedReference
        || !lockedObject
        || lockedReference.privateObjectId !== asset.source.privateObjectId
        || lockedReference.packageRecordId !== lockedDraft.packageRecordId
        || lockedObject.packageRecordId !== lockedDraft.packageRecordId
        || lockedObject.state !== 'active'
        || lockedObject.quotaReleasedAt !== null
        || (
          lockedDraft.packageType === 'mod'
          && lockedObject.ownerProfileId !== lockedDraft.ownerProfileId
        )
      ) {
        return failure('DRAFT_DATA_INVALID');
      }
    } else if (lockedReference || lockedObject) {
      return failure('DRAFT_DATA_INVALID');
    }

    const deleting = record.operation.kind !== 'rename';
    const proposedDraft = record.operation.kind === 'rename'
      ? renameDraftAsset(
          lockedDraft.draft,
          record.assetId,
          record.operation.path,
          record.references,
        )
      : record.operation.kind === 'delete_cover'
        ? deleteDraftCover(lockedDraft.draft, record.assetId, record.references)
        : deleteDraftAsset(lockedDraft.draft, record.assetId, record.references);
    return {
      draft: proposedDraft,
      changedSlices: assetMutationChangedSlices(
        lockedDraft.draft,
        proposedDraft,
      ),
      identityDelta: {
        createdEntryIds: [],
        deletedEntryIds: [],
        createdAssetIds: [],
        deletedAssetIds: deleting ? [record.assetId] : [],
      },
      result: undefined,
      ...(deleting && lockedReference ? {
        async afterWrite({ transaction: writeTransaction }) {
          const deletedReferences = await writeTransaction
            .delete(workshopDraftPrivateImageReferences)
            .where(and(
            eq(workshopDraftPrivateImageReferences.draftId, record.draftId),
            eq(workshopDraftPrivateImageReferences.assetId, assetRecordId),
            eq(
              workshopDraftPrivateImageReferences.privateObjectId,
              lockedReference.privateObjectId,
            ),
            ))
            .returning({ assetId: workshopDraftPrivateImageReferences.assetId });
          if (deletedReferences.length !== 1) {
            throw new Error('Draft private image reference changed during asset deletion');
          }
          const [finalObject] = await writeTransaction.select({
            privateObjectId: workshopPrivateImageObjects.privateObjectId,
            state: workshopPrivateImageObjects.state,
            referenceCount: workshopPrivateImageObjects.referenceCount,
            unreferencedAt: workshopPrivateImageObjects.unreferencedAt,
          }).from(workshopPrivateImageObjects).where(eq(
            workshopPrivateImageObjects.privateObjectId,
            lockedReference.privateObjectId,
          )).for('update');
          if (!finalObject) {
            throw new Error('Draft private image object disappeared during asset deletion');
          }
          if (
            finalObject.state === 'active'
            && finalObject.referenceCount === 0
            && finalObject.unreferencedAt !== null
          ) {
            const pendingDelete = await transitionDisposablePrivateImageToPendingDelete(
              writeTransaction,
              finalObject.privateObjectId,
              finalObject.unreferencedAt,
            );
            if (!pendingDelete) {
              throw new Error('Draft private image could not enter GC');
            }
            gcHandoffs = Object.freeze([Object.freeze({
              privateObjectId: pendingDelete.privateObjectId,
              availableAt: pendingDelete.pendingDeleteAt,
            })]);
          }
        },
      } : {}),
    };
  });
  if (!mutation.ok) return mutation;
  return {
    ok: true as const,
    value: Object.freeze({
      ...(record.operation.kind === 'rename'
        ? {
            ...mutation.value.savedDraft,
            assetId: record.assetId,
            path: record.operation.path,
          }
        : { ...mutation.value.savedDraft, assetId: record.assetId }),
      gcHandoffs,
    }),
  };
}

/** Ids are drawn in handoff order, then scheduling locks objects in a stable order. */
export async function schedulePrivateImageGcHandoffs(
  transaction: WorkshopDatabaseTransaction,
  handoffs: readonly PrivateImageGcHandoff[],
  generateId: () => string,
): Promise<readonly string[]> {
  if (handoffs.length === 0) return Object.freeze([]);
  const records = handoffs.map(handoff => Object.freeze({
    ...handoff,
    outboxId: workshopPackageRecordIdSchema.parse(generateId()),
  }));
  const outboxIds: string[] = [];
  const sortedRecords = [...records].sort((left, right) => (
    left.privateObjectId.localeCompare(right.privateObjectId)
  ));
  for (const record of sortedRecords) {
    const scheduled = await scheduleAssetGcCleanup(transaction, record);
    if (scheduled.created) outboxIds.push(scheduled.outboxId);
  }
  return Object.freeze(outboxIds);
}

export async function persistUnpublishedPackageDeletion(
  transaction: WorkshopDatabaseTransaction,
  record: DeleteUnpublishedPackageRecord,
  generateCleanupRecordId: () => string = uuidV7,
  participant?: UnpublishedPackageDeletionParticipant<WorkshopDatabaseTransaction>,
): Promise<PersistenceResult<PersistedDeletedUnpublishedPackageMutation>> {
  const [lookup] = await transaction
    .select({
      packageType: workshopPackages.type,
      ownerProfileId: workshopPackages.ownerProfileId,
    })
    .from(workshopPackages)
    .where(eq(workshopPackages.packageRecordId, record.packageRecordId))
    .limit(1);
  if (
    !lookup
    || (lookup.packageType === 'mod' && lookup.ownerProfileId !== record.actor.profileId)
    || !hasWorkshopPackageMutationCapability(
      record.actor,
      lookup.packageType,
      lookup.ownerProfileId,
      'edit_owned_mod',
    )
  ) {
    return failure('PACKAGE_NOT_FOUND');
  }

  const [lockedPackage] = await transaction
    .select({
      packageRecordId: workshopPackages.packageRecordId,
      firstPublishedAt: workshopPackages.firstPublishedAt,
    })
    .from(workshopPackages)
    .where(eq(workshopPackages.packageRecordId, record.packageRecordId))
    .for('update');
  if (!lockedPackage) return failure('PACKAGE_NOT_FOUND');
  if (lockedPackage.firstPublishedAt !== null) return failure('PACKAGE_ALREADY_PUBLISHED');

  const cleanupHandoff = await lockPublicationCleanupHandoff(
    transaction,
    record.packageRecordId,
  );
  const registryHandoff = await lockRegistryCleanupHandoff(
    transaction,
    record.packageRecordId,
  );
  if (registryHandoff.disposition === 'in_progress') {
    return failure('PACKAGE_WORKFLOW_ACTIVE');
  }
  if (registryHandoff.disposition === 'published') {
    return failure('PACKAGE_ALREADY_PUBLISHED');
  }
  if (
    cleanupHandoff
    && registryHandoff.disposition === 'cleanup'
    && cleanupHandoff.environment !== registryHandoff.environment
  ) {
    throw new Error('Package cleanup handoffs cross an environment boundary');
  }

  const packageUsage = await lockWorkshopPackageUsage(
    transaction,
    record.packageRecordId,
    lookup.packageType === 'mod' ? [record.actor.profileId] : [],
  );
  if (!packageUsage) return failure('PROFILE_USAGE_NOT_FOUND');
  const usage = lookup.packageType === 'mod'
    ? packageUsage.get(record.actor.profileId)
    : undefined;
  if (lookup.packageType === 'mod' && !usage) return failure('PROFILE_USAGE_NOT_FOUND');

  const [allocation] = await transaction.select({
    workItemId: workshopUnpublishedQuotaAllocations.workItemId,
    contentOwnerProfileId: workshopUnpublishedQuotaAllocations.contentOwnerProfileId,
    contentBytes: workshopUnpublishedQuotaAllocations.contentBytes,
  }).from(workshopUnpublishedQuotaAllocations).where(eq(
    workshopUnpublishedQuotaAllocations.packageRecordId,
    record.packageRecordId,
  )).for('update');
  if (
    !allocation
    || (lookup.packageType === 'mod'
      ? allocation.contentOwnerProfileId !== record.actor.profileId
      : allocation.contentOwnerProfileId !== null || allocation.contentBytes !== 0)
  ) {
    return failure('DRAFT_DATA_INVALID');
  }
  const [draftRow] = await transaction.select({
    draftId: workshopAuthoringDrafts.draftId,
    revision: workshopAuthoringDrafts.revision,
    contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
    contentHash: workshopAuthoringDrafts.contentHash,
    payloadBytes: workshopAuthoringDrafts.payloadBytes,
    baseContentHash: workshopAuthoringDrafts.baseContentHash,
    basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
  })
    .from(workshopAuthoringDrafts)
    .innerJoin(
      workshopPackageVersionWorkflows,
      eq(
        workshopPackageVersionWorkflows.workItemId,
        workshopAuthoringDrafts.workItemId,
      ),
    )
    .innerJoin(
      workshopPackages,
      eq(
        workshopPackages.packageRecordId,
        workshopPackageVersionWorkflows.packageRecordId,
      ),
    )
    .where(and(
      eq(workshopPackages.packageRecordId, record.packageRecordId),
      eq(workshopPackageVersionWorkflows.workItemId, allocation.workItemId),
    ))
    .for('update', { of: workshopAuthoringDrafts });
  if (!draftRow) return failure('DRAFT_DATA_INVALID');
  try {
    await readMaterializedAuthoringDraft(transaction, draftRow);
  } catch (cause) {
    return failure('DRAFT_DATA_INVALID', cause);
  }
  const reclaimedDraftBytes = allocation.contentBytes;
  const affectedPrivateObjects = await transaction.select({
    privateObjectId: workshopPrivateImageObjects.privateObjectId,
  }).from(workshopPrivateImageObjects).where(and(
    eq(workshopPrivateImageObjects.packageRecordId, record.packageRecordId),
    inArray(workshopPrivateImageObjects.state, ['planned', 'active']),
  )).orderBy(asc(workshopPrivateImageObjects.privateObjectId)).for('update');

  let hasCleanupBatch = false;
  if (cleanupHandoff) {
    await persistPublicationCleanupHandoff(transaction, {
      handoff: cleanupHandoff,
      cleanupBatchId: record.cleanupBatchId,
      packageRecordId: record.packageRecordId,
      requestedAt: new Date(record.requestedAt),
      generateCleanupRecordId,
    });
    hasCleanupBatch = true;
  }
  if (registryHandoff.disposition === 'cleanup') {
    hasCleanupBatch = await persistRegistryCleanupHandoff(transaction, {
      handoff: registryHandoff,
      cleanupBatchId: record.cleanupBatchId,
      packageRecordId: record.packageRecordId,
      requestedAt: new Date(record.requestedAt),
      existingBatch: hasCleanupBatch,
      generateCleanupRecordId,
    }) || hasCleanupBatch;
    await deleteRegistryCleanupLedger(transaction, registryHandoff);
  }
  const cleanupBatchIds = hasCleanupBatch ? [record.cleanupBatchId] : [];
  const cleanupOutboxId = hasCleanupBatch
    ? (await schedulePublicationCleanup(transaction, {
        outboxId: record.cleanupOutboxId,
        cleanupBatchId: record.cleanupBatchId,
        availableAt: new Date(record.requestedAt),
      })).outboxId
    : null;

  // The cascade below removes rows that recorded objects outside this aggregate.
  const participantOutboxIds = participant === undefined
    ? []
    : await participant(transaction, {
        packageRecordId: record.packageRecordId,
        requestedAt: new Date(record.requestedAt),
      });

  const [deleted] = await transaction.delete(workshopPackages)
    .where(and(
      eq(workshopPackages.packageRecordId, record.packageRecordId),
      isNull(workshopPackages.firstPublishedAt),
    ))
    .returning({ packageRecordId: workshopPackages.packageRecordId });
  if (!deleted) return failure('PACKAGE_ALREADY_PUBLISHED');

  const affectedPrivateObjectIds = affectedPrivateObjects.map(
    object => object.privateObjectId,
  );
  const finalPrivateObjects = affectedPrivateObjectIds.length === 0
    ? []
    : await transaction.select({
        privateObjectId: workshopPrivateImageObjects.privateObjectId,
        state: workshopPrivateImageObjects.state,
        referenceCount: workshopPrivateImageObjects.referenceCount,
        unreferencedAt: workshopPrivateImageObjects.unreferencedAt,
      }).from(workshopPrivateImageObjects).where(inArray(
        workshopPrivateImageObjects.privateObjectId,
        affectedPrivateObjectIds,
      )).orderBy(asc(workshopPrivateImageObjects.privateObjectId)).for('update');
  const gcHandoffs: PrivateImageGcHandoff[] = [];
  for (const object of finalPrivateObjects) {
    if (
      object.referenceCount !== 0
      || (object.state === 'active' && object.unreferencedAt === null)
      || !['planned', 'active'].includes(object.state)
    ) continue;
    const pendingDelete = await transitionDisposablePrivateImageToPendingDelete(
      transaction,
      object.privateObjectId,
      object.unreferencedAt ?? new Date(record.requestedAt),
    );
    if (!pendingDelete) {
      throw new Error('Deleted package private image could not enter GC');
    }
    gcHandoffs.push(Object.freeze({
      privateObjectId: pendingDelete.privateObjectId,
      availableAt: pendingDelete.pendingDeleteAt,
    }));
  }

  const response: DeletedUnpublishedPackage = {
    packageRecordId: record.packageRecordId,
    releasedSlug: true,
    reclaimedDraftBytes,
    cleanupBatchIds,
  };
  return {
    ok: true as const,
    value: Object.freeze({
      response,
      cleanupOutboxId,
      participantOutboxIds: Object.freeze([...participantOutboxIds]),
      gcHandoffs: Object.freeze(gcHandoffs),
    }),
  };
}
