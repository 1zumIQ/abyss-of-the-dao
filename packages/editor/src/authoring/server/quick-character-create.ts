import 'server-only';

import semver from 'semver';
import { v4 as uuidV4, v7 as uuidV7 } from 'uuid';

import { createQuickCharacterDraft, QUICK_CHARACTER_POOL_COMPONENT_ID } from '@daoyuan/editor/domain/quick-character';
import type { CreateQuickCharacterCommandV1 } from '@daoyuan/editor/domain/quick-character-contracts';
import {
  WorkshopAuthoringError,
  workshopDraftIdSchema,
} from '@daoyuan/editor/domain/contracts';
import {
  workshopPackageRecordIdSchema,
  workshopWorkItemIdSchema,
  type CreatedPackageDraft,
} from '@daoyuan/editor/authoring/domain/contracts';
import { encodeAuthoringDraftForStorage } from '@daoyuan/editor/drafts/draft-storage';
import { requireWorkshopCapability, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  loadPublishedWorkshopRegistryCardCatalog,
  type WorkshopRegistryCardCatalogLoader,
} from '@daoyuan/registry/server/card-catalog';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { workshopCreationCommandHash } from './creation-command';
import { persistWorkshopPackageDraft } from './drizzle-package-create';
import { unwrapWorkshopAuthoringPersistenceResult } from './persistence';

type QuickCharacterCreateOptions = Readonly<{
  generateId?: () => string;
  loadCardCatalog?: WorkshopRegistryCardCatalogLoader;
}>;

export async function createWorkshopQuickCharacterDraft(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: CreateQuickCharacterCommandV1,
  options: QuickCharacterCreateOptions = {},
): Promise<CreatedPackageDraft> {
  requireWorkshopCapability(actor, 'create_mod');
  const generateId = options.generateId ?? uuidV7;
  const { clientRequestId, characterName } = command.data;
  return unwrapWorkshopAuthoringPersistenceResult(await persistWorkshopPackageDraft(transaction, {
    actor,
    type: 'mod',
    authoringMode: 'single_character',
    slug: `character_${clientRequestId.replaceAll('-', '').toLowerCase()}`,
    clientRequestId,
    creationCommandHash: workshopCreationCommandHash({ kind: 'quick_character', characterName }),
    packageRecordId: workshopPackageRecordIdSchema.parse(generateId()),
    workItemId: workshopWorkItemIdSchema.parse(generateId()),
    draftId: workshopDraftIdSchema.parse(generateId()),
    // Resolve once, after replay lookup: retries retain their original version and draft edits.
    encodedDraft: async () => {
      const catalog = await (options.loadCardCatalog ?? loadPublishedWorkshopRegistryCardCatalog)();
      const versions = catalog
        .filter(({ manifest }) => manifest.components.some(({ id }) => id === QUICK_CHARACTER_POOL_COMPONENT_ID))
        .map(({ manifest }) => manifest.coreVersion);
      const latestVersion = versions.sort(semver.rcompare)[0];
      if (!latestVersion) {
        throw new WorkshopAuthoringError(
          'RELATION_TARGET_UNAVAILABLE',
          'The Workshop character injection component has no available version',
        );
      }
      return encodeAuthoringDraftForStorage(createQuickCharacterDraft(characterName, latestVersion, {
        entryId: () => `entry_${generateId()}`,
        regexId: uuidV4,
      }));
    },
  }));
}
