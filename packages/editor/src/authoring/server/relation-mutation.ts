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
import { loadPublishedWorkshopRegistryCardCatalog } from '@daoyuan/registry/server/card-catalog';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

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

export const updateWorkshopDraftRelations = promiseFunction(Effect.fn('editor.update-workshop-draft-relations')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: UpdateDraftRelationsCommandV1,
  options: WorkshopDraftRelationsMutationOptions = {},
): Effect.fn.Return<SavedAuthoringDraft, unknown> {
  requireWorkshopCapability(actor, 'edit_owned_mod');
  const targetIds = [...new Set([
    ...Object.keys(command.data.dependencies),
    ...Object.keys(command.data.conflicts),
  ])].sort();
  const relationCatalog = options.relationCatalog ?? registryRelationCatalog();
  if (!(yield* awaitPort(relationCatalog.areAvailableTargets(transaction, targetIds)))) {
    throw new WorkshopAuthoringError(
      'RELATION_TARGET_UNAVAILABLE',
      'A requested Workshop relation target is unavailable',
    );
  }
  const mutation = unwrapWorkshopAuthoringPersistenceResult(
    (yield* persistWorkshopDraftMutation(transaction, {
      actor,
      draftId: command.data.draftId,
      expectedRevision: command.data.expectedRevision,
      reduce: (currentDraft) => ({
        draft: updateDraftRelations(currentDraft, command.data),
        changedSlices: RELATIONS_SLICE,
        identityDelta: { createdEntryIds: [], deletedEntryIds: [], createdAssetIds: [], deletedAssetIds: [] },
        result: null,
      }),
    })),
  );
  return mutation.savedDraft;
}));
