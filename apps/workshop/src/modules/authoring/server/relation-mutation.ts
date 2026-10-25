import 'server-only';

import {
  WorkshopAuthoringError,
  type SavedAuthoringDraft,
} from '@daoyuan/editor/domain/contracts';
import {
  updateDraftRelations,
  type UpdateDraftRelationsCommandV1,
} from '@daoyuan/editor/domain/section-mutations';
import type { AuthoringDraftSliceAddressV2 } from '@daoyuan/domain/mod-content/draft-slices';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import { loadPublishedWorkshopRegistryCardCatalog } from '@/modules/registry/server/card-catalog';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { persistWorkshopDraftMutation } from './drizzle-draft-write';
import { createDrizzleWorkshopAuthoringRegistryRelationLookup } from './drizzle-registry-relation-catalog';
import { unwrapWorkshopAuthoringPersistenceResult } from './persistence';
import {
  createWorkshopAuthoringRegistryRelationCatalog,
  type WorkshopAuthoringRelationCatalog,
} from './registry-relation-catalog';

const RELATIONS_SLICE = [{ kind: 'relations', itemKey: '' }] as const satisfies
  readonly AuthoringDraftSliceAddressV2[];

type WorkshopDraftRelationsMutationOptions = Readonly<{
  relationCatalog?: WorkshopAuthoringRelationCatalog<WorkshopDatabaseTransaction>;
}>;

function registryRelationCatalog(): WorkshopAuthoringRelationCatalog<WorkshopDatabaseTransaction> {
  return createWorkshopAuthoringRegistryRelationCatalog(
    createDrizzleWorkshopAuthoringRegistryRelationLookup(),
    loadPublishedWorkshopRegistryCardCatalog,
  );
}

export async function updateWorkshopDraftRelations(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftRelationsCommandV1,
  options: WorkshopDraftRelationsMutationOptions = {},
): Promise<SavedAuthoringDraft> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  const targetIds = [...new Set([
    ...Object.keys(command.data.dependencies),
    ...Object.keys(command.data.conflicts),
  ])].sort();
  const relationCatalog = options.relationCatalog ?? registryRelationCatalog();
  if (!await relationCatalog.areAvailableTargets(transaction, targetIds)) {
    throw new WorkshopAuthoringError(
      'RELATION_TARGET_UNAVAILABLE',
      'A requested Workshop relation target is unavailable',
    );
  }
  const mutation = unwrapWorkshopAuthoringPersistenceResult(
    await persistWorkshopDraftMutation(transaction, {
      actor,
      draftId: command.data.draftId,
      expectedRevision: command.data.expectedRevision,
      reduce: (currentDraft) => ({
        draft: updateDraftRelations(currentDraft, command.data),
        changedSlices: RELATIONS_SLICE,
        identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
        result: null,
      }),
    }),
  );
  return mutation.savedDraft;
}
