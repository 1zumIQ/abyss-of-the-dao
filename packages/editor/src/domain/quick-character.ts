import type { ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';

import { createBlankAuthoringDraft } from './blank-draft';
import { createDraftEntry } from './entry-mutations';
import type { DraftEntryIdentityFactory } from '@daoyuan/editor/domain/kinds';
import { quickCharacterNameSchema, quickCharacterTitle } from './quick-character-contracts';

/** Initializes ordinary authoring content; the editing experience stays on the package. */
export function createQuickCharacterDraft(
  name: string,
  identities: DraftEntryIdentityFactory,
): ReadonlyAuthoringDraftData {
  const characterName = quickCharacterNameSchema.parse(name);
  return createDraftEntry(
    createBlankAuthoringDraft(quickCharacterTitle(characterName)),
    { type: 'character', label: characterName },
    identities,
  ).draft;
}
