import 'server-only';

import {
  WORKSHOP_MUTABLE_DRAFT_QUOTA_BYTES,
  loadedAuthoringDraftSchemaV1,
  type AuthoringPackageListItem,
  type CreatedPackageDraft,
  type DeletedUnpublishedPackage,
  type LoadedAuthoringDraft,
  type SavedAuthoringDraft,
} from '@/modules/authoring/domain';
import type { AuthoringDraftDataV1, DraftEntryV1 } from '@/modules/content/domain';
import {
  hasWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type {
  CreatePackageDraftRecord,
  DeleteUnpublishedPackageRecord,
  GetAuthoringDraftRecord,
  ListAuthoringPackagesRecord,
  PersistenceFailure,
  SaveAuthoringDraftRecord,
  WorkshopAuthoringPersistence,
} from '@/modules/authoring/server/persistence';
import {
  workshopAuthoringDrafts,
  workshopPackages,
  workshopPackageVersionWorkflows,
  workshopProfileUsage,
} from '@/platform/database/schema';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import {
  and,
  asc,
  desc,
  eq,
  isNull,
  or,
} from 'drizzle-orm';

import { decodeAuthoringDraftFromStorage } from './draft-storage';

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
  frozenAt: Date | null;
  updatedAt: Date;
}>;

const failure = (code: PersistenceFailure['code']): PersistenceFailure => ({ ok: false, code });

function canAccessPackage(
  actor: WorkshopActor,
  packageType: 'dlc' | 'mod',
  ownerProfileId: string | null,
): boolean {
  if (packageType === 'mod') return ownerProfileId === actor.profileId;
  return hasWorkshopCapability(actor, 'manage_dlc');
}

function decodeDraftRow(row: AuthoringDraftRow): LoadedAuthoringDraft | null {
  try {
    if (!row.packageId) return null;
    const decoded = decodeAuthoringDraftFromStorage(row.contentEnvelope);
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
  } catch {
    return null;
  }
}

function entryPlatformIdentity(entry: DraftEntryV1): Readonly<{
  type: DraftEntryV1['type'];
  localId: number | string;
  variantIds: readonly string[];
}> {
  if (entry.type === 'regex') {
    return { type: entry.type, localId: entry.content.id, variantIds: [] };
  }
  if (entry.type === 'character') {
    return {
      type: entry.type,
      localId: entry.content.worldbook.id,
      variantIds: entry.content.portraitVariants.map(({ id }) => id),
    };
  }
  return { type: entry.type, localId: entry.content.id, variantIds: [] };
}

function changedServerOwnedDraftFields(
  current: AuthoringDraftDataV1,
  proposed: AuthoringDraftDataV1,
): boolean {
  if (requireCanonicalJson(current.assets) !== requireCanonicalJson(proposed.assets)) return true;

  const proposedEntryIds = new Set(Object.keys(proposed.entries));
  for (const orderedEntryId of [
    ...proposed.ordering.worldbookOrder,
    ...proposed.ordering.regexOrder,
  ]) {
    if (!proposedEntryIds.has(orderedEntryId)) return true;
  }

  for (const [entryId, proposedEntry] of Object.entries(proposed.entries)) {
    const currentEntry = current.entries[entryId];
    if (!currentEntry) return true;
    const currentIdentity = entryPlatformIdentity(currentEntry);
    const proposedIdentity = entryPlatformIdentity(proposedEntry);
    if (
      proposedIdentity.type !== currentIdentity.type
      || proposedIdentity.localId !== currentIdentity.localId
    ) {
      return true;
    }
    const currentVariantIds = new Set(currentIdentity.variantIds);
    if (proposedIdentity.variantIds.some((variantId) => !currentVariantIds.has(variantId))) {
      return true;
    }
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
    frozenAt: workshopAuthoringDrafts.frozenAt,
    updatedAt: workshopAuthoringDrafts.updatedAt,
  } as const;
}

export function createDrizzleAuthoringPersistence(): WorkshopAuthoringPersistence<
  WorkshopDatabaseTransaction
> {
  return Object.freeze({
    async createPackageDraft(
      transaction: WorkshopDatabaseTransaction,
      record: CreatePackageDraftRecord,
    ) {
      const { actor, encodedDraft } = record;
      let nextMutableDraftBytes: number | null = null;

      if (record.type === 'mod') {
        const [usage] = await transaction
          .select({ mutableDraftBytes: workshopProfileUsage.mutableDraftBytes })
          .from(workshopProfileUsage)
          .where(eq(workshopProfileUsage.profileId, actor.profileId))
          .for('update');
        if (!usage) return failure('PROFILE_USAGE_NOT_FOUND');
        const nextBytes = usage.mutableDraftBytes + encodedDraft.payloadBytes;
        nextMutableDraftBytes = nextBytes;
        if (nextBytes > WORKSHOP_MUTABLE_DRAFT_QUOTA_BYTES) {
          return failure('MUTABLE_DRAFT_QUOTA_EXCEEDED');
        }
      }

      const [createdPackage] = await transaction.insert(workshopPackages).values({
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

      await transaction.insert(workshopPackageVersionWorkflows).values({
        workItemId: record.workItemId,
        packageRecordId: record.packageRecordId,
        status: 'draft',
        createdByProfileId: actor.profileId,
      });
      await transaction.insert(workshopAuthoringDrafts).values({
        draftId: record.draftId,
        workItemId: record.workItemId,
        revision: 0,
        contentEnvelope: encodedDraft.envelope,
        contentHash: encodedDraft.contentHash,
        payloadBytes: encodedDraft.payloadBytes,
        createdByProfileId: actor.profileId,
        updatedByProfileId: actor.profileId,
      });

      if (record.type === 'mod' && nextMutableDraftBytes !== null) {
        await transaction.update(workshopProfileUsage).set({
          mutableDraftBytes: nextMutableDraftBytes,
          updatedAt: new Date(),
        }).where(eq(workshopProfileUsage.profileId, actor.profileId));
      }

      const value: CreatedPackageDraft = {
        packageRecordId: record.packageRecordId,
        packageId: createdPackage.packageId,
        workItemId: record.workItemId,
        draftId: record.draftId,
        revision: 0,
      };
      return { ok: true as const, value };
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
      if (!row || !canAccessPackage(record.actor, row.packageType, row.ownerProfileId)) {
        return failure('DRAFT_NOT_FOUND');
      }
      const value = decodeDraftRow(row);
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

      const items: AuthoringPackageListItem[] = [];
      for (const row of rows) {
        const loaded = decodeDraftRow(row);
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
    },

    async saveDraft(
      transaction: WorkshopDatabaseTransaction,
      record: SaveAuthoringDraftRecord,
    ) {
      const [lookup] = await transaction
        .select({
          workItemId: workshopAuthoringDrafts.workItemId,
          packageRecordId: workshopPackageVersionWorkflows.packageRecordId,
          packageType: workshopPackages.type,
          ownerProfileId: workshopPackages.ownerProfileId,
        })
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
      if (!lookup || !canAccessPackage(record.actor, lookup.packageType, lookup.ownerProfileId)) {
        return failure('DRAFT_NOT_FOUND');
      }

      let usage: { mutableDraftBytes: number } | undefined;
      if (lookup.packageType === 'mod') {
        [usage] = await transaction
          .select({ mutableDraftBytes: workshopProfileUsage.mutableDraftBytes })
          .from(workshopProfileUsage)
          .where(eq(workshopProfileUsage.profileId, record.actor.profileId))
          .for('update');
        if (!usage) return failure('PROFILE_USAGE_NOT_FOUND');
      }

      const [lockedPackage] = await transaction
        .select({ packageRecordId: workshopPackages.packageRecordId })
        .from(workshopPackages)
        .where(and(
          eq(workshopPackages.packageRecordId, lookup.packageRecordId),
          isNull(workshopPackages.deletedAt),
        ))
        .for('update');
      if (!lockedPackage) return failure('DRAFT_NOT_FOUND');

      const [workItem] = await transaction
        .select({
          workItemId: workshopPackageVersionWorkflows.workItemId,
          status: workshopPackageVersionWorkflows.status,
        })
        .from(workshopPackageVersionWorkflows)
        .where(eq(workshopPackageVersionWorkflows.workItemId, lookup.workItemId))
        .for('update');
      if (!workItem) return failure('DRAFT_NOT_FOUND');

      const [draft] = await transaction
        .select({
          revision: workshopAuthoringDrafts.revision,
          contentEnvelope: workshopAuthoringDrafts.contentEnvelope,
          contentHash: workshopAuthoringDrafts.contentHash,
          payloadBytes: workshopAuthoringDrafts.payloadBytes,
          frozenAt: workshopAuthoringDrafts.frozenAt,
        })
        .from(workshopAuthoringDrafts)
        .where(eq(workshopAuthoringDrafts.draftId, record.draftId))
        .for('update');
      if (!draft) return failure('DRAFT_NOT_FOUND');
      if (workItem.status !== 'draft' || draft.frozenAt !== null) {
        return failure('DRAFT_NOT_EDITABLE');
      }
      if (draft.revision !== record.expectedRevision) {
        return failure('DRAFT_REVISION_CONFLICT');
      }

      let currentDraft: AuthoringDraftDataV1;
      try {
        currentDraft = decodeAuthoringDraftFromStorage(draft.contentEnvelope).data;
      } catch {
        return failure('DRAFT_DATA_INVALID');
      }
      if (changedServerOwnedDraftFields(currentDraft, record.draft)) {
        return failure('SERVER_OWNED_DRAFT_FIELD_CHANGED');
      }

      if (
        draft.contentHash === record.encodedDraft.contentHash
        && draft.payloadBytes === record.encodedDraft.payloadBytes
      ) {
        const value: SavedAuthoringDraft = {
          draftId: record.draftId,
          revision: draft.revision,
          changed: false,
          payloadBytes: draft.payloadBytes,
        };
        return { ok: true as const, value };
      }

      let nextMutableDraftBytes: number | null = null;
      if (lookup.packageType === 'mod' && usage) {
        nextMutableDraftBytes = usage.mutableDraftBytes - draft.payloadBytes
          + record.encodedDraft.payloadBytes;
        if (
          nextMutableDraftBytes < 0
          || nextMutableDraftBytes > WORKSHOP_MUTABLE_DRAFT_QUOTA_BYTES
        ) {
          return failure('MUTABLE_DRAFT_QUOTA_EXCEEDED');
        }
      }

      const nextRevision = record.expectedRevision + 1;
      const [updated] = await transaction.update(workshopAuthoringDrafts).set({
        revision: nextRevision,
        contentEnvelope: record.encodedDraft.envelope,
        contentHash: record.encodedDraft.contentHash,
        payloadBytes: record.encodedDraft.payloadBytes,
        updatedByProfileId: record.actor.profileId,
        updatedAt: new Date(),
      }).where(and(
        eq(workshopAuthoringDrafts.draftId, record.draftId),
        eq(workshopAuthoringDrafts.revision, record.expectedRevision),
        isNull(workshopAuthoringDrafts.frozenAt),
      )).returning({ revision: workshopAuthoringDrafts.revision });
      if (!updated) return failure('DRAFT_REVISION_CONFLICT');

      if (lookup.packageType === 'mod' && nextMutableDraftBytes !== null) {
        await transaction.update(workshopProfileUsage).set({
          mutableDraftBytes: nextMutableDraftBytes,
          updatedAt: new Date(),
        }).where(eq(workshopProfileUsage.profileId, record.actor.profileId));
      }

      const value: SavedAuthoringDraft = {
        draftId: record.draftId,
        revision: updated.revision,
        changed: true,
        payloadBytes: record.encodedDraft.payloadBytes,
      };
      return { ok: true as const, value };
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
      if (!lookup || !canAccessPackage(record.actor, lookup.packageType, lookup.ownerProfileId)) {
        return failure('PACKAGE_NOT_FOUND');
      }

      let usage: { mutableDraftBytes: number } | undefined;
      if (lookup.packageType === 'mod') {
        [usage] = await transaction
          .select({ mutableDraftBytes: workshopProfileUsage.mutableDraftBytes })
          .from(workshopProfileUsage)
          .where(eq(workshopProfileUsage.profileId, record.actor.profileId))
          .for('update');
        if (!usage) return failure('PROFILE_USAGE_NOT_FOUND');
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

      const mutableDrafts = await transaction
        .select({ payloadBytes: workshopAuthoringDrafts.payloadBytes })
        .from(workshopAuthoringDrafts)
        .innerJoin(
          workshopPackageVersionWorkflows,
          eq(workshopPackageVersionWorkflows.workItemId, workshopAuthoringDrafts.workItemId),
        )
        .where(and(
          eq(workshopPackageVersionWorkflows.packageRecordId, record.packageRecordId),
          isNull(workshopAuthoringDrafts.frozenAt),
        ))
        .for('update');
      const reclaimedDraftBytes = mutableDrafts.reduce<number>(
        (total, draft) => total + draft.payloadBytes,
        0,
      );
      if (lookup.packageType === 'mod' && usage) {
        const nextMutableDraftBytes = usage.mutableDraftBytes - reclaimedDraftBytes;
        if (nextMutableDraftBytes < 0) return failure('PROFILE_USAGE_NOT_FOUND');
        await transaction.update(workshopProfileUsage).set({
          mutableDraftBytes: nextMutableDraftBytes,
          updatedAt: new Date(),
        }).where(eq(workshopProfileUsage.profileId, record.actor.profileId));
      }

      const [deleted] = await transaction.delete(workshopPackages)
        .where(and(
          eq(workshopPackages.packageRecordId, record.packageRecordId),
          isNull(workshopPackages.firstPublishedAt),
        ))
        .returning({ packageRecordId: workshopPackages.packageRecordId });
      if (!deleted) return failure('PACKAGE_ALREADY_PUBLISHED');

      const value: DeletedUnpublishedPackage = {
        packageRecordId: record.packageRecordId,
        releasedSlug: true,
        reclaimedDraftBytes,
      };
      return { ok: true as const, value };
    },
  });
}
