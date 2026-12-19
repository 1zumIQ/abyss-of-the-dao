import 'server-only';

import { createBlankAuthoringDraft } from '@daoyuan/editor/domain/blank-draft';
import { isCardOwner, workshopDlcPackageId, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import {
  workshopDraftIdSchema,
} from '@daoyuan/editor/domain/contracts';
import {
  workshopPackageRecordIdSchema,
  workshopWorkItemIdSchema,
  type CreatePackageDraftCommandV1,
  type CreatedPackageDraft,
} from '@daoyuan/editor/authoring/domain';
import { encodeAuthoringDraftForStorage } from '@daoyuan/editor/drafts/draft-storage';
import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { v7 as uuidV7 } from 'uuid';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';

import { persistWorkshopPackageDraft } from './drizzle-package-create';
import { workshopCreationCommandHash } from './creation-command';
import { unwrapWorkshopAuthoringPersistenceResult } from './persistence';

export function createWorkshopPackageDraft(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  type: WorkshopPackageType,
  command: CreatePackageDraftCommandV1,
  generateId: () => string = uuidV7,
): Promise<CreatedPackageDraft> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(actor, type === 'dlc' ? 'manage_dlc' : 'create_mod');
    const draft = createBlankAuthoringDraft(command.data.displayName);
    if (type === 'dlc' && isCardOwner(workshopDlcPackageId(command.data.slug))) {
      return unwrapWorkshopAuthoringPersistenceResult<CreatedPackageDraft>({ ok: false, code: 'PACKAGE_SLUG_CONFLICT' });
    }
    return unwrapWorkshopAuthoringPersistenceResult((yield* persistWorkshopPackageDraft(transaction, {
      actor,
      type,
      slug: command.data.slug,
      clientRequestId: command.data.clientRequestId,
      creationCommandHash: workshopCreationCommandHash({
        kind: 'initial_package',
        packageType: type,
        displayName: command.data.displayName,
        slug: command.data.slug,
      }),
      packageRecordId: workshopPackageRecordIdSchema.parse(generateId()),
      workItemId: workshopWorkItemIdSchema.parse(generateId()),
      draftId: workshopDraftIdSchema.parse(generateId()),
      encodedDraft: encodeAuthoringDraftForStorage(draft),
    })));
  }));
}
