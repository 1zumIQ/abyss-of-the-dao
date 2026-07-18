import 'server-only';

import {
  WORKSHOP_MUTABLE_DRAFT_QUOTA_BYTES,
  loadedAuthoringDraftSchemaV1,
  type AuthoringPackageListItem,
  type CreatedPackageDraft,
  type DeletedUnpublishedPackage,
  type LoadedAuthoringDraft,
} from '@/modules/authoring/domain';
import {
  authoringDraftDataSchemaV1,
  entryIdSchema,
  projectDraftEntryPlatformIdentity,
  type AuthoringDraftDataV1,
} from '@/modules/content/domain';
import {
  hasWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type {
  CreatePackageDraftRecord,
  DeleteUnpublishedPackageRecord,
  GetAuthoringDraftRecord,
  ListAuthoringPackagesRecord,
  MutateAuthoringDraftRecord,
  MutatedAuthoringDraft,
  PersistenceFailure,
  PersistenceResult,
  SaveAuthoringDraftRecord,
  WorkshopAuthoringPersistence,
} from '@/modules/authoring/server/persistence';
import {
  workshopAuthoringDrafts,
  workshopPackageEntryIdentities,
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

import {
  decodeAuthoringDraftFromStorage,
  encodeAuthoringDraftForStorage,
  type EncodedAuthoringDraft,
} from './draft-storage';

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

type EditableDraft = Readonly<{
  packageRecordId: string;
  packageType: 'dlc' | 'mod';
  usage: Readonly<{ mutableDraftBytes: number }> | undefined;
  revision: number;
  contentEnvelope: unknown;
  contentHash: string;
  payloadBytes: number;
}>;

type DraftUpdateProposal<Result> = Readonly<{
  encodedDraft: EncodedAuthoringDraft;
  createdEntryIds: readonly string[];
  result: Result;
}>;

type DraftProposalFactory<Result> = (
  currentDraft: AuthoringDraftDataV1,
) => PersistenceFailure | DraftUpdateProposal<Result>;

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

function requireExactEntryIdentityDelta(
  current: AuthoringDraftDataV1,
  proposed: AuthoringDraftDataV1,
  declaredCreatedEntryIds: readonly string[],
  declaredDeletedEntryIds: readonly string[],
): readonly string[] {
  const currentEntryIds = new Set(Object.keys(current.entries));
  const proposedEntryIds = new Set(Object.keys(proposed.entries));
  const actualCreatedEntryIds = [...proposedEntryIds]
    .filter((entryId) => !currentEntryIds.has(entryId))
    .sort();
  const actualDeletedEntryIds = [...currentEntryIds]
    .filter((entryId) => !proposedEntryIds.has(entryId))
    .sort();
  const createdEntryIds = declaredCreatedEntryIds.map((entryId) => entryIdSchema.parse(entryId));
  const deletedEntryIds = declaredDeletedEntryIds.map((entryId) => entryIdSchema.parse(entryId));
  if (
    !sameStringSet(actualCreatedEntryIds, createdEntryIds)
    || !sameStringSet(actualDeletedEntryIds, deletedEntryIds)
  ) {
    throw new Error('Trusted Draft mutation entry identity delta does not match its content diff');
  }
  return Object.freeze(actualCreatedEntryIds);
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

async function lockEditableDraft(
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    actor: WorkshopActor;
    draftId: string;
    expectedRevision: number;
  }>,
): Promise<PersistenceResult<EditableDraft>> {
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
    .select({
      packageRecordId: workshopPackages.packageRecordId,
      packageType: workshopPackages.type,
      ownerProfileId: workshopPackages.ownerProfileId,
    })
    .from(workshopPackages)
    .where(and(
      eq(workshopPackages.packageRecordId, lookup.packageRecordId),
      isNull(workshopPackages.deletedAt),
    ))
    .for('update');
  if (
    !lockedPackage
    || !canAccessPackage(record.actor, lockedPackage.packageType, lockedPackage.ownerProfileId)
  ) {
    return failure('DRAFT_NOT_FOUND');
  }

  const [workItem] = await transaction
    .select({
      workItemId: workshopPackageVersionWorkflows.workItemId,
      status: workshopPackageVersionWorkflows.status,
    })
    .from(workshopPackageVersionWorkflows)
    .where(and(
      eq(workshopPackageVersionWorkflows.workItemId, lookup.workItemId),
      eq(workshopPackageVersionWorkflows.packageRecordId, lockedPackage.packageRecordId),
    ))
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
    .where(and(
      eq(workshopAuthoringDrafts.draftId, record.draftId),
      eq(workshopAuthoringDrafts.workItemId, workItem.workItemId),
    ))
    .for('update');
  if (!draft) return failure('DRAFT_NOT_FOUND');
  if (workItem.status !== 'draft' || draft.frozenAt !== null) {
    return failure('DRAFT_NOT_EDITABLE');
  }
  if (draft.revision !== record.expectedRevision) {
    return failure('DRAFT_REVISION_CONFLICT');
  }

  return {
    ok: true,
    value: {
      packageRecordId: lockedPackage.packageRecordId,
      packageType: lockedPackage.packageType,
      usage,
      revision: draft.revision,
      contentEnvelope: draft.contentEnvelope,
      contentHash: draft.contentHash,
      payloadBytes: draft.payloadBytes,
    },
  };
}

async function applyDraftUpdate<Result>(
  transaction: WorkshopDatabaseTransaction,
  record: Readonly<{
    actor: WorkshopActor;
    draftId: string;
    expectedRevision: number;
  }>,
  createProposal: DraftProposalFactory<Result>,
): Promise<PersistenceResult<MutatedAuthoringDraft<Result>>> {
  const locked = await lockEditableDraft(transaction, record);
  if (!locked.ok) return locked;

  let currentDraft: AuthoringDraftDataV1;
  try {
    currentDraft = decodeAuthoringDraftFromStorage(locked.value.contentEnvelope).data;
  } catch {
    return failure('DRAFT_DATA_INVALID');
  }

  const proposal = createProposal(currentDraft);
  if (!('encodedDraft' in proposal)) return proposal;
  const { encodedDraft } = proposal;
  if (
    locked.value.contentHash === encodedDraft.contentHash
    && locked.value.payloadBytes === encodedDraft.payloadBytes
  ) {
    return {
      ok: true,
      value: {
        savedDraft: {
          draftId: record.draftId,
          revision: locked.value.revision,
          changed: false,
          payloadBytes: locked.value.payloadBytes,
        },
        result: proposal.result,
      },
    };
  }

  let nextMutableDraftBytes: number | null = null;
  if (locked.value.packageType === 'mod' && locked.value.usage) {
    const candidateMutableDraftBytes = locked.value.usage.mutableDraftBytes
      - locked.value.payloadBytes
      + encodedDraft.payloadBytes;
    if (
      candidateMutableDraftBytes < 0
      || candidateMutableDraftBytes > WORKSHOP_MUTABLE_DRAFT_QUOTA_BYTES
    ) {
      return failure('MUTABLE_DRAFT_QUOTA_EXCEEDED');
    }
    nextMutableDraftBytes = candidateMutableDraftBytes;
  }

  const nextRevision = record.expectedRevision + 1;
  const [updated] = await transaction.update(workshopAuthoringDrafts).set({
    revision: nextRevision,
    contentEnvelope: encodedDraft.envelope,
    contentHash: encodedDraft.contentHash,
    payloadBytes: encodedDraft.payloadBytes,
    updatedByProfileId: record.actor.profileId,
    updatedAt: new Date(),
  }).where(and(
    eq(workshopAuthoringDrafts.draftId, record.draftId),
    eq(workshopAuthoringDrafts.revision, record.expectedRevision),
    isNull(workshopAuthoringDrafts.frozenAt),
  )).returning({ revision: workshopAuthoringDrafts.revision });
  if (!updated) return failure('DRAFT_REVISION_CONFLICT');

  if (proposal.createdEntryIds.length > 0) {
    await transaction.insert(workshopPackageEntryIdentities).values(
      proposal.createdEntryIds.map((entryId) => ({
        entryId: entryId.slice('entry_'.length),
        packageRecordId: locked.value.packageRecordId,
      })),
    );
  }

  if (locked.value.packageType === 'mod' && nextMutableDraftBytes !== null) {
    await transaction.update(workshopProfileUsage).set({
      mutableDraftBytes: nextMutableDraftBytes,
      updatedAt: new Date(),
    }).where(eq(workshopProfileUsage.profileId, record.actor.profileId));
  }

  return {
    ok: true,
    value: {
      savedDraft: {
        draftId: record.draftId,
        revision: updated.revision,
        changed: true,
        payloadBytes: encodedDraft.payloadBytes,
      },
      result: proposal.result,
    },
  };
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
      const result = await applyDraftUpdate(transaction, record, (currentDraft) => {
        const proposedDraft = authoringDraftDataSchemaV1.parse(record.draft);
        if (changedServerOwnedDraftFields(currentDraft, proposedDraft)) {
          return failure('SERVER_OWNED_DRAFT_FIELD_CHANGED');
        }
        return {
          encodedDraft: encodeAuthoringDraftForStorage(proposedDraft),
          createdEntryIds: [],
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
      return applyDraftUpdate(transaction, record, (currentDraft) => {
        const mutation = record.reduce(structuredClone(currentDraft));
        const proposedDraft = authoringDraftDataSchemaV1.parse(mutation.draft);
        const createdEntryIds = requireExactEntryIdentityDelta(
          currentDraft,
          proposedDraft,
          mutation.identityDelta.createdEntryIds,
          mutation.identityDelta.deletedEntryIds,
        );
        return {
          encodedDraft: encodeAuthoringDraftForStorage(proposedDraft),
          createdEntryIds,
          result: mutation.result,
        };
      });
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
