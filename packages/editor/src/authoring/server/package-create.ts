import 'server-only';

import { createBlankAuthoringDraft } from '@daoyuan/editor/domain/blank-draft';
import type { AuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { bundledReleases, workshopDlcPackageId, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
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
import { portStep } from '@daoyuan/effect-kit/ports';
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
  loadBundle?: (packageId: string) => Promise<Pick<AuthoringDraftData, 'entries' | 'version' | 'dependencies' | 'ordering'>>,
): Promise<CreatedPackageDraft> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(actor, type === 'dlc' ? 'manage_dlc' : 'create_mod');
    const draft = createBlankAuthoringDraft(command.data.displayName);
    const bundle = type === 'dlc'
      ? bundledReleases.find(candidate => candidate.packageId === workshopDlcPackageId(command.data.slug))
      : undefined;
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
      encodedDraft: bundle ? () => runPromise(Effect.gen(function* () {
        if (!loadBundle) throw new Error('Preinstalled package originals are unavailable');
        const initial = yield* portStep(() => loadBundle(bundle.packageId));
        return encodeAuthoringDraftForStorage({ ...draft, ...initial });
      })) : encodeAuthoringDraftForStorage(draft),
    })));
  }));
}
