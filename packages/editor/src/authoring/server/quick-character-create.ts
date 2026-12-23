import 'server-only';

import { v4 as uuidV4, v7 as uuidV7 } from 'uuid';

import { workshopEntryId } from '@daoyuan/content/workshop-identity';
import { createQuickCharacterDraft } from '@daoyuan/editor/domain/quick-character';
import type { CreateQuickCharacterCommandV1 } from '@daoyuan/editor/domain/quick-character-contracts';
import { workshopDraftIdSchema } from '@daoyuan/editor/domain/contracts';
import {
  workshopPackageRecordIdSchema,
  workshopWorkItemIdSchema,
  type CreatedPackageDraft,
} from '@daoyuan/editor/authoring/domain';
import { encodeAuthoringDraftForStorage } from '@daoyuan/editor/drafts/draft-storage';
import { requireWorkshopCapability, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';

import { workshopCreationCommandHash } from './creation-command';
import { persistWorkshopPackageDraft } from './drizzle-package-create';
import { unwrapWorkshopAuthoringPersistenceResult } from './persistence';

type QuickCharacterCreateOptions = Readonly<{
  generateId?: () => string;
}>;

export function createWorkshopQuickCharacterDraft(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: CreateQuickCharacterCommandV1,
  options: QuickCharacterCreateOptions = {},
): Promise<CreatedPackageDraft> {
  return runPromise(Effect.gen(function* () {
    requireWorkshopCapability(actor, 'create_mod');
    const generateId = options.generateId ?? uuidV7;
    const { clientRequestId, characterName } = command.data;
    return unwrapWorkshopAuthoringPersistenceResult((yield* persistWorkshopPackageDraft(transaction, {
      actor,
      type: 'mod',
      authoringMode: 'single_character',
      slug: `character_${clientRequestId.replaceAll('-', '').toLowerCase()}`,
      clientRequestId,
      creationCommandHash: workshopCreationCommandHash({ kind: 'quick_character', characterName }),
      packageRecordId: workshopPackageRecordIdSchema.parse(generateId()),
      workItemId: workshopWorkItemIdSchema.parse(generateId()),
      draftId: workshopDraftIdSchema.parse(generateId()),
      // Initialize after replay lookup so retries retain the saved draft and entry identity.
      encodedDraft: () => encodeAuthoringDraftForStorage(createQuickCharacterDraft(characterName, {
        entryId: () => workshopEntryId(generateId()),
        regexId: uuidV4,
      })),
    })));
  }));
}
