import 'server-only';

import {
  WORKSHOP_MUTABLE_DRAFT_QUOTA_BYTES,
  type CreatedPackageDraft,
  type SavedAuthoringDraft,
} from '@/modules/authoring/domain';
import type {
  CreatePackageDraftRecord,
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
import {
  withWorkshopDb,
  type WorkshopDatabaseExecutor,
} from '@/platform/database/server';
import { and, eq, isNull } from 'drizzle-orm';

type PgError = Readonly<{
  code?: unknown;
  constraint?: unknown;
}>;

function isSlugConflict(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current !== 'object' || current === null) return false;
    const candidate = current as PgError & { cause?: unknown };
    if (
      candidate.code === '23505'
      && [
        'workshop_packages_package_id_unique',
        'workshop_packages_mod_owner_slug_unique',
        'workshop_packages_dlc_slug_unique',
      ].includes(String(candidate.constraint))
    ) {
      return true;
    }
    current = candidate.cause;
  }
  return false;
}

const failure = (code: PersistenceFailure['code']): PersistenceFailure => ({ ok: false, code });

export function createDrizzleAuthoringPersistence(
  execute: WorkshopDatabaseExecutor = withWorkshopDb,
): WorkshopAuthoringPersistence {
  return Object.freeze({
    async createPackageDraft(record: CreatePackageDraftRecord) {
      try {
        return await execute((database) => database.transaction(async (transaction) => {
          const { input, encodedDraft } = record;
          let nextMutableDraftBytes: number | null = null;

          if (input.type === 'mod') {
            const [usage] = await transaction
              .select({ mutableDraftBytes: workshopProfileUsage.mutableDraftBytes })
              .from(workshopProfileUsage)
              .where(eq(workshopProfileUsage.profileId, input.ownerProfileId))
              .for('update');
            if (!usage) return failure('PROFILE_USAGE_NOT_FOUND');
            nextMutableDraftBytes = usage.mutableDraftBytes + encodedDraft.payloadBytes;
            if (nextMutableDraftBytes > WORKSHOP_MUTABLE_DRAFT_QUOTA_BYTES) {
              return failure('MUTABLE_DRAFT_QUOTA_EXCEEDED');
            }
          }

          const [createdPackage] = await transaction.insert(workshopPackages).values({
            packageRecordId: record.packageRecordId,
            type: input.type,
            slug: input.slug,
            ownerProfileId: input.type === 'mod' ? input.ownerProfileId : null,
            publisherId: input.type === 'mod' ? input.publisherId : null,
            createdByProfileId: input.createdByProfileId,
          }).returning({ packageId: workshopPackages.packageId });
          if (!createdPackage?.packageId) {
            throw new Error('Workshop package insert did not return its generated identity');
          }

          await transaction.insert(workshopPackageVersionWorkflows).values({
            workItemId: record.workItemId,
            packageRecordId: record.packageRecordId,
            status: 'draft',
            createdByProfileId: input.createdByProfileId,
          });
          await transaction.insert(workshopAuthoringDrafts).values({
            draftId: record.draftId,
            workItemId: record.workItemId,
            revision: 0,
            contentEnvelope: encodedDraft.envelope,
            contentHash: encodedDraft.contentHash,
            payloadBytes: encodedDraft.payloadBytes,
            createdByProfileId: input.createdByProfileId,
            updatedByProfileId: input.createdByProfileId,
          });

          if (input.type === 'mod' && nextMutableDraftBytes !== null) {
            await transaction.update(workshopProfileUsage).set({
              mutableDraftBytes: nextMutableDraftBytes,
              updatedAt: new Date(),
            }).where(eq(workshopProfileUsage.profileId, input.ownerProfileId));
          }

          const value: CreatedPackageDraft = {
            packageRecordId: record.packageRecordId,
            packageId: createdPackage.packageId,
            workItemId: record.workItemId,
            draftId: record.draftId,
            revision: 0,
          };
          return { ok: true as const, value };
        }));
      } catch (error) {
        if (isSlugConflict(error)) return failure('PACKAGE_SLUG_CONFLICT');
        throw error;
      }
    },

    async saveDraft(record: SaveAuthoringDraftRecord) {
      return execute((database) => database.transaction(async (transaction) => {
        const { input, encodedDraft } = record;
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
          .where(eq(workshopAuthoringDrafts.draftId, input.draftId))
          .limit(1);
        if (!lookup) return failure('DRAFT_NOT_FOUND');

        let usage: { mutableDraftBytes: number } | undefined;
        if (lookup.packageType === 'mod') {
          if (!lookup.ownerProfileId) return failure('DRAFT_NOT_EDITABLE');
          [usage] = await transaction
            .select({ mutableDraftBytes: workshopProfileUsage.mutableDraftBytes })
            .from(workshopProfileUsage)
            .where(eq(workshopProfileUsage.profileId, lookup.ownerProfileId))
            .for('update');
          if (!usage) return failure('PROFILE_USAGE_NOT_FOUND');
        }

        const [lockedPackage] = await transaction
          .select({ packageRecordId: workshopPackages.packageRecordId })
          .from(workshopPackages)
          .where(eq(workshopPackages.packageRecordId, lookup.packageRecordId))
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
            contentHash: workshopAuthoringDrafts.contentHash,
            payloadBytes: workshopAuthoringDrafts.payloadBytes,
            frozenAt: workshopAuthoringDrafts.frozenAt,
          })
          .from(workshopAuthoringDrafts)
          .where(eq(workshopAuthoringDrafts.draftId, input.draftId))
          .for('update');
        if (!draft) return failure('DRAFT_NOT_FOUND');
        if (workItem.status !== 'draft' || draft.frozenAt !== null) {
          return failure('DRAFT_NOT_EDITABLE');
        }
        if (draft.revision !== input.expectedRevision) {
          return failure('DRAFT_REVISION_CONFLICT');
        }

        if (
          draft.contentHash === encodedDraft.contentHash
          && draft.payloadBytes === encodedDraft.payloadBytes
        ) {
          const value: SavedAuthoringDraft = {
            draftId: input.draftId,
            revision: draft.revision,
            changed: false,
            payloadBytes: draft.payloadBytes,
          };
          return { ok: true as const, value };
        }

        let nextMutableDraftBytes: number | null = null;
        if (lookup.packageType === 'mod' && lookup.ownerProfileId && usage) {
          nextMutableDraftBytes = usage.mutableDraftBytes - draft.payloadBytes
            + encodedDraft.payloadBytes;
          if (nextMutableDraftBytes > WORKSHOP_MUTABLE_DRAFT_QUOTA_BYTES) {
            return failure('MUTABLE_DRAFT_QUOTA_EXCEEDED');
          }
        }

        const nextRevision = input.expectedRevision + 1;
        const [updated] = await transaction.update(workshopAuthoringDrafts).set({
          revision: nextRevision,
          contentEnvelope: encodedDraft.envelope,
          contentHash: encodedDraft.contentHash,
          payloadBytes: encodedDraft.payloadBytes,
          updatedByProfileId: input.updatedByProfileId,
          updatedAt: new Date(),
        }).where(and(
          eq(workshopAuthoringDrafts.draftId, input.draftId),
          eq(workshopAuthoringDrafts.revision, input.expectedRevision),
          isNull(workshopAuthoringDrafts.frozenAt),
        )).returning({ revision: workshopAuthoringDrafts.revision });
        if (!updated) return failure('DRAFT_REVISION_CONFLICT');

        if (
          lookup.packageType === 'mod'
          && lookup.ownerProfileId
          && nextMutableDraftBytes !== null
        ) {
          await transaction.update(workshopProfileUsage).set({
            mutableDraftBytes: nextMutableDraftBytes,
            updatedAt: new Date(),
          }).where(eq(workshopProfileUsage.profileId, lookup.ownerProfileId));
        }

        const value: SavedAuthoringDraft = {
          draftId: input.draftId,
          revision: updated.revision,
          changed: true,
          payloadBytes: encodedDraft.payloadBytes,
        };
        return { ok: true as const, value };
      }));
    },
  });
}
