import 'server-only';

import {
  deleteDraftAsset,
  deleteDraftCover,
  loadedAuthoringDraftSchemaV1,
  renameDraftAsset,
  requireWorkshopAuthoringDraftSectionSizes,
  type AuthoringPackageListItem,
  type CreatedNextVersionDraft,
  type CreatedPackageDraft,
  type DeletedUnpublishedPackage,
  type LoadedAuthoringDraft,
} from '@/modules/authoring/domain';
import {
  authoringDraftDataSchemaV1,
  packageVersionSchema,
  projectDraftEntryPlatformIdentity,
  type AuthoringDraftDataV1,
} from '@/modules/content/domain';
import {
  encodeAuthoringDraftForStorage,
} from '@/modules/content/server';
import {
  scheduleAssetGcCleanup,
  schedulePublicationCleanup,
} from '@/modules/cleanup/server';
import {
  readMaterializedAuthoringDraft,
  readMaterializedAuthoringDrafts,
} from '@/modules/content/server/drizzle-draft-slices';
import {
  hasWorkshopCapability,
  hasWorkshopPackageMutationCapability,
  WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES,
} from '@/modules/identity/domain';
import type {
  CreateNextVersionDraftRecord,
  CreatePackageDraftRecord,
  DeleteUnpublishedPackageRecord,
  GetAuthoringDraftRecord,
  ListAuthoringPackagesRecord,
  MutateAuthoringDraftRecord,
  MutateDraftAssetRecord,
  PersistenceFailure,
  SchedulePrivateImageGcHandoffRecord,
  SaveAuthoringDraftRecord,
  WorkshopAuthoringPersistence,
} from '@/modules/authoring/server/persistence';
import {
  workshopAuthoringDrafts,
  workshopDraftPrivateImageReferences,
  workshopPackageReleaseAssetLineage,
  workshopPackageReleaseAuthoringSnapshots,
  workshopPackageReleases,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopPrivateImageObjects,
  workshopProfileUsage,
  workshopUnpublishedQuotaAllocations,
} from '@/platform/database/schema';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  or,
  sql,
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
import { projectPackageReleaseSnapshotToDraft } from './release-draft';

type AuthoringDraftRow = Readonly<{
  packageRecordId: string;
  packageId: string | null;
  packageType: 'dlc' | 'mod';
  slug: string;
  ownerProfileId: string | null;
  workItemId: string;
  workItemStatus: 'draft' | 'submitted' | 'awaiting_review' | 'rejected' | 'approved'
    | 'publishing' | 'publish_failed' | 'published';
  draftId: string;
  revision: number;
  contentEnvelope: unknown;
  contentHash: string;
  payloadBytes: number;
  baseContentHash: string;
  basePayloadBytes: number;
  frozenAt: Date | null;
  updatedAt: Date;
}>;

function requireDatabaseDate(value: Date | string | null): Date {
  if (value === null) throw new Error('Workshop private image GC time is missing');
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error('Workshop private image GC time is invalid');
  }
  return parsed;
}

const failure = (code: PersistenceFailure['code']): PersistenceFailure => ({ ok: false, code });

class PackageDraftCreationRollback extends Error {
  constructor(readonly code: PersistenceFailure['code']) {
    super(`Workshop package Draft creation rolled back: ${code}`);
    this.name = 'PackageDraftCreationRollback';
  }
}

function rollbackPackageDraftCreation(code: PersistenceFailure['code']): never {
  throw new PackageDraftCreationRollback(code);
}

async function decodeDraftRow(
  transaction: WorkshopDatabaseTransaction,
  row: AuthoringDraftRow,
): Promise<LoadedAuthoringDraft | null> {
  try {
    const decoded = await readMaterializedAuthoringDraft(transaction, row);
    return projectLoadedDraft(row, decoded);
  } catch {
    return null;
  }
}

function projectLoadedDraft(
  row: AuthoringDraftRow,
  decoded: Awaited<ReturnType<typeof readMaterializedAuthoringDraft>>,
): LoadedAuthoringDraft | null {
  if (!row.packageId) return null;
  return loadedAuthoringDraftSchemaV1.parse({
    packageRecordId: row.packageRecordId,
    packageId: row.packageId,
    packageType: row.packageType,
    slug: row.slug,
    workItemId: row.workItemId,
    workItemStatus: row.workItemStatus,
    draftId: row.draftId,
    revision: row.revision,
    schemaVersion: decoded.schemaVersion,
    migrated: decoded.migrated,
    draft: decoded.data,
    updatedAt: row.updatedAt.toISOString(),
  });
}

function sameStringSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  const rightSet = new Set(right);
  return rightSet.size === right.length && left.every((value) => rightSet.has(value));
}

function changedServerOwnedDraftFields(
  current: AuthoringDraftDataV1,
  proposed: AuthoringDraftDataV1,
): boolean {
  if (requireCanonicalJson(current.assets) !== requireCanonicalJson(proposed.assets)) return true;
  if (!sameStringSet(Object.keys(current.dependencies), Object.keys(proposed.dependencies))) {
    return true;
  }
  if (!sameStringSet(Object.keys(current.conflicts), Object.keys(proposed.conflicts))) {
    return true;
  }

  const currentEntryIds = Object.keys(current.entries);
  const proposedEntryIds = Object.keys(proposed.entries);
  if (!sameStringSet(currentEntryIds, proposedEntryIds)) return true;

  const proposedEntryIdSet = new Set(proposedEntryIds);
  for (const orderedEntryId of [
    ...proposed.ordering.worldbookOrder,
    ...proposed.ordering.regexOrder,
  ]) {
    if (!proposedEntryIdSet.has(orderedEntryId)) return true;
  }

  for (const [entryId, proposedEntry] of Object.entries(proposed.entries)) {
    const currentEntry = current.entries[entryId];
    if (!currentEntry) return true;
    const currentIdentity = projectDraftEntryPlatformIdentity(currentEntry);
    const proposedIdentity = projectDraftEntryPlatformIdentity(proposedEntry);
    if (
      proposedIdentity.type !== currentIdentity.type
      || proposedIdentity.localId !== currentIdentity.localId
    ) {
      return true;
    }
    if (!sameStringSet(currentIdentity.variantIds, proposedIdentity.variantIds)) return true;
  }

  for (const entry of Object.values(proposed.entries)) {
    if (entry.type !== 'character') continue;
    const referencedAssetIds = [
      entry.content.portrait,
      ...entry.content.portraitVariants.map(({ image }) => image),
    ].filter((assetId): assetId is string => assetId !== null);
    if (referencedAssetIds.some((assetId) => !(assetId in proposed.assets))) return true;
  }
  return false;
}

function authoringDraftSelection() {
  return {
    packageRecordId: workshopPackages.packageRecordId,
    packageId: workshopPackages.packageId,
    packageType: workshopPackages.type,
    slug: workshopPackages.slug,
    ownerProfileId: workshopPackages.ownerProfileId,
    workItemId: workshopPackageVersionWorkflows.workItemId,
    workItemStatus: workshopPackageVersionWorkflows.status,
    draftId: workshopAuthoringDrafts.draftId,
    revision: workshopAuthoringDrafts.revision,
    contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
    contentHash: workshopAuthoringDrafts.contentHash,
    payloadBytes: workshopAuthoringDrafts.payloadBytes,
    baseContentHash: workshopAuthoringDrafts.baseContentHash,
    basePayloadBytes: workshopAuthoringDrafts.basePayloadBytes,
    frozenAt: workshopAuthoringDrafts.frozenAt,
    updatedAt: workshopAuthoringDrafts.updatedAt,
  } as const;
}

export function createDrizzleAuthoringPersistence(
  generateCleanupRecordId: () => string = uuidV7,
): WorkshopAuthoringPersistence<
  WorkshopDatabaseTransaction
> {
  return Object.freeze({
    async createPackageDraft(
      transaction: WorkshopDatabaseTransaction,
      record: CreatePackageDraftRecord,
    ) {
      const { actor, encodedDraft } = record;
      try {
        return await transaction.transaction(async (savepoint) => {
          /*
           * Package deletion locks package -> usage. Insert first here as well: the
           * uncommitted package row and slug unique-index entry establish the same
           * package/slug serialization boundary before this mutation locks usage.
           */
          const [createdPackage] = await savepoint.insert(workshopPackages).values({
            packageRecordId: record.packageRecordId,
            type: record.type,
            slug: record.slug,
            ownerProfileId: record.type === 'mod' ? actor.profileId : null,
            publisherId: record.type === 'mod' ? actor.publisherId : null,
            createdByProfileId: actor.profileId,
          }).returning({ packageId: workshopPackages.packageId });
          if (!createdPackage?.packageId) {
            throw new Error('Workshop package insert did not return its generated identity');
          }

          if (record.type === 'mod') {
            const [usage] = await savepoint
              .select({
                unpublishedContentBytes: workshopProfileUsage.unpublishedContentBytes,
              })
              .from(workshopProfileUsage)
              .where(eq(workshopProfileUsage.profileId, actor.profileId))
              .for('update');
            if (!usage) rollbackPackageDraftCreation('PROFILE_USAGE_NOT_FOUND');

            const nextUnpublishedContentBytes = usage.unpublishedContentBytes
              + encodedDraft.payloadBytes;
            if (nextUnpublishedContentBytes > WORKSHOP_UNPUBLISHED_CONTENT_QUOTA_BYTES) {
              rollbackPackageDraftCreation('MUTABLE_DRAFT_QUOTA_EXCEEDED');
            }
          }

          await savepoint.insert(workshopPackageVersionWorkflows).values({
            workItemId: record.workItemId,
            packageRecordId: record.packageRecordId,
            status: 'draft',
            createdByProfileId: actor.profileId,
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
            createdByProfileId: actor.profileId,
            updatedByProfileId: actor.profileId,
          });
          await savepoint.insert(workshopUnpublishedQuotaAllocations).values({
            packageRecordId: record.packageRecordId,
            workItemId: record.workItemId,
            contentOwnerProfileId: record.type === 'mod' ? actor.profileId : null,
            contentBytes: record.type === 'mod' ? encodedDraft.payloadBytes : 0,
          });

          const value: CreatedPackageDraft = {
            packageRecordId: record.packageRecordId,
            packageId: createdPackage.packageId,
            workItemId: record.workItemId,
            draftId: record.draftId,
            revision: 0,
          };
          return { ok: true as const, value };
        });
      } catch (error) {
        if (error instanceof PackageDraftCreationRollback) return failure(error.code);
        throw error;
      }
    },

    async createNextVersionDraft(
      transaction: WorkshopDatabaseTransaction,
      record: CreateNextVersionDraftRecord,
    ) {
      return transaction.transaction(async (savepoint) => {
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
        } catch {
          return failure('PACKAGE_RELEASE_DATA_INVALID');
        }
        const encodedDraft = encodeAuthoringDraftForStorage(projectedDraft);

        if (lockedPackage.packageType === 'mod') {
          const usageByProfile = await lockWorkshopPackageUsage(
            savepoint,
            record.packageRecordId,
            [record.actor.profileId],
          );
          const usage = usageByProfile?.get(record.actor.profileId);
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
        await savepoint.insert(workshopUnpublishedQuotaAllocations).values({
          packageRecordId: record.packageRecordId,
          workItemId: record.workItemId,
          contentOwnerProfileId: lockedPackage.packageType === 'mod'
            ? record.actor.profileId
            : null,
          contentBytes: lockedPackage.packageType === 'mod'
            ? encodedDraft.payloadBytes
            : 0,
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
    },

    async getDraft(
      transaction: WorkshopDatabaseTransaction,
      record: GetAuthoringDraftRecord,
    ) {
      const [row] = await transaction
        .select(authoringDraftSelection())
        .from(workshopAuthoringDrafts)
        .innerJoin(
          workshopPackageVersionWorkflows,
          eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId),
        )
        .innerJoin(
          workshopPackages,
          eq(workshopPackages.packageRecordId, workshopPackageVersionWorkflows.packageRecordId),
        )
        .where(and(
          eq(workshopAuthoringDrafts.draftId, record.draftId),
          isNull(workshopPackages.deletedAt),
        ))
        .limit(1);
      if (
        !row
        || !hasWorkshopPackageMutationCapability(
          record.actor,
          row.packageType,
          row.ownerProfileId,
          'edit_owned_mod',
        )
      ) {
        return failure('DRAFT_NOT_FOUND');
      }
      const value = await decodeDraftRow(transaction, row);
      if (!value) return failure('DRAFT_DATA_INVALID');
      return { ok: true as const, value };
    },

    async listPackages(
      transaction: WorkshopDatabaseTransaction,
      record: ListAuthoringPackagesRecord,
    ) {
      const canManageDlc = hasWorkshopCapability(record.actor, 'manage_dlc');
      const visibility = canManageDlc
        ? or(
          and(
            eq(workshopPackages.type, 'mod'),
            eq(workshopPackages.ownerProfileId, record.actor.profileId),
          ),
          eq(workshopPackages.type, 'dlc'),
        )
        : and(
          eq(workshopPackages.type, 'mod'),
          eq(workshopPackages.ownerProfileId, record.actor.profileId),
        );
      const rows = await transaction
        .select(authoringDraftSelection())
        .from(workshopAuthoringDrafts)
        .innerJoin(
          workshopPackageVersionWorkflows,
          eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId),
        )
        .innerJoin(
          workshopPackages,
          eq(workshopPackages.packageRecordId, workshopPackageVersionWorkflows.packageRecordId),
        )
        .where(and(visibility, isNull(workshopPackages.deletedAt)))
        .orderBy(desc(workshopAuthoringDrafts.updatedAt), asc(workshopPackages.packageId));

      try {
        const materialized = await readMaterializedAuthoringDrafts(transaction, rows);
        const items: AuthoringPackageListItem[] = [];
        for (const row of rows) {
          const decoded = materialized.get(row.draftId);
          const loaded = decoded ? projectLoadedDraft(row, decoded) : null;
          if (!loaded) return failure('DRAFT_DATA_INVALID');
          items.push({
            packageRecordId: loaded.packageRecordId,
            packageId: loaded.packageId,
            packageType: loaded.packageType,
            slug: loaded.slug,
            workItemId: loaded.workItemId,
            workItemStatus: loaded.workItemStatus,
            draftId: loaded.draftId,
            revision: loaded.revision,
            version: loaded.draft.version,
            displayName: loaded.draft.displayName,
            updatedAt: loaded.updatedAt,
          });
        }
        return { ok: true as const, value: Object.freeze(items) };
      } catch {
        return failure('DRAFT_DATA_INVALID');
      }
    },

    async saveDraft(
      transaction: WorkshopDatabaseTransaction,
      record: SaveAuthoringDraftRecord,
    ) {
      const result = await applyDraftUpdate(transaction, record, ({ lockedDraft }) => {
        const proposedDraft = authoringDraftDataSchemaV1.parse(record.draft);
        if (changedServerOwnedDraftFields(lockedDraft.draft, proposedDraft)) {
          return failure('SERVER_OWNED_DRAFT_FIELD_CHANGED');
        }
        return {
          draft: proposedDraft,
          identityDelta: {
            createdEntryIds: [],
            deletedEntryIds: [],
            createdAssetIds: [],
            deletedAssetIds: [],
          },
          result: undefined,
        };
      });
      if (!result.ok) return result;
      return { ok: true as const, value: result.value.savedDraft };
    },

    async mutateDraft<Result>(
      transaction: WorkshopDatabaseTransaction,
      record: MutateAuthoringDraftRecord<Result>,
    ) {
      return applyDraftUpdate(transaction, record, ({ lockedDraft }) => {
        const mutation = record.reduce(structuredClone(lockedDraft.draft));
        return {
          draft: mutation.draft,
          identityDelta: mutation.identityDelta,
          result: mutation.result,
        };
      });
    },

    async mutateAsset(
      transaction: WorkshopDatabaseTransaction,
      record: MutateDraftAssetRecord,
    ) {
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
              && lockedObject.ownerProfileId !== record.actor.profileId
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
                availableAt: sql<Date | string | null>`${
                  workshopPrivateImageObjects.unreferencedAt
                } + interval '24 hours'`,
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
                && finalObject.availableAt !== null
              ) {
                gcHandoffs = Object.freeze([Object.freeze({
                  privateObjectId: finalObject.privateObjectId,
                  availableAt: requireDatabaseDate(finalObject.availableAt),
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
    },

    async schedulePrivateImageGcHandoffs(
      transaction: WorkshopDatabaseTransaction,
      records: readonly SchedulePrivateImageGcHandoffRecord[],
    ) {
      const outboxIds: string[] = [];
      const sortedRecords = [...records].sort((left, right) => (
        left.privateObjectId.localeCompare(right.privateObjectId)
      ));
      for (const record of sortedRecords) {
        const scheduled = await scheduleAssetGcCleanup(transaction, record);
        if (scheduled.created) outboxIds.push(scheduled.outboxId);
      }
      return Object.freeze(outboxIds);
    },

    async deleteUnpublishedPackage(
      transaction: WorkshopDatabaseTransaction,
      record: DeleteUnpublishedPackageRecord,
    ) {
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
      const [draftRow] = await transaction.select(authoringDraftSelection())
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
      if (!draftRow || !await decodeDraftRow(transaction, draftRow)) {
        return failure('DRAFT_DATA_INVALID');
      }
      const reclaimedDraftBytes = allocation.contentBytes;
      const affectedPrivateObjects = await transaction.select({
        privateObjectId: workshopPrivateImageObjects.privateObjectId,
      }).from(workshopPrivateImageObjects).where(and(
        eq(workshopPrivateImageObjects.packageRecordId, record.packageRecordId),
        gt(workshopPrivateImageObjects.referenceCount, 0),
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
            availableAt: sql<Date | string | null>`${
              workshopPrivateImageObjects.unreferencedAt
            } + interval '24 hours'`,
          }).from(workshopPrivateImageObjects).where(inArray(
            workshopPrivateImageObjects.privateObjectId,
            affectedPrivateObjectIds,
          )).orderBy(asc(workshopPrivateImageObjects.privateObjectId)).for('update');
      const gcHandoffs = Object.freeze(finalPrivateObjects.flatMap((object) => (
        object.state === 'active'
        && object.referenceCount === 0
        && object.unreferencedAt !== null
        && object.availableAt !== null
          ? [Object.freeze({
              privateObjectId: object.privateObjectId,
              availableAt: requireDatabaseDate(object.availableAt),
            })]
          : []
      )));

      const response: DeletedUnpublishedPackage = {
        packageRecordId: record.packageRecordId,
        releasedSlug: true,
        reclaimedDraftBytes,
        cleanupBatchIds,
      };
      return {
        ok: true as const,
        value: Object.freeze({ response, cleanupOutboxId, gcHandoffs }),
      };
    },
  });
}
