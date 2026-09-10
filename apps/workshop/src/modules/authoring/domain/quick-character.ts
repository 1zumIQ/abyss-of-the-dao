import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/catalog/embed/protocol/workshop-character-regex-contract';

import { authoringDraftDataSchemaV2, type AuthoringDraftDataV2 } from '@/modules/content/domain/draft';
import { packageVersionSchema } from '@/modules/content/domain/manifest';

import { createBlankAuthoringDraft } from './blank-draft';
import { createDraftEntry, type DraftEntryIdentityFactory } from './entry-mutations';
import { quickCharacterNameSchema, quickCharacterTitle } from './quick-character-contracts';

export const QUICK_CHARACTER_POOL_COMPONENT_ID = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop;

/** Initializes ordinary authoring content; the editing experience stays on the package. */
export function createQuickCharacterDraft(
  name: string,
  latestVersion: string,
  identities: DraftEntryIdentityFactory,
): AuthoringDraftDataV2 {
  const characterName = quickCharacterNameSchema.parse(name);
  const version = packageVersionSchema.parse(latestVersion);
  const { draft, entryId } = createDraftEntry(
    createBlankAuthoringDraft(quickCharacterTitle(characterName)),
    { type: 'character', label: characterName },
    identities,
  );
  const entry = draft.entries[entryId]!;
  if (entry.type !== 'character') throw new Error('Expected a character draft entry');
  const worldbook = entry.content.worldbook;
  return authoringDraftDataSchemaV2.parse({
    ...draft,
    dependencies: {
      [QUICK_CHARACTER_POOL_COMPONENT_ID]: `^${version}`,
    },
    entries: {
      [entryId]: {
        ...entry,
        content: {
          ...entry.content,
          worldbook: {
            ...worldbook,
            position: 'after_char',
            extensions: {
              ...worldbook.extensions,
              position: 1,
              exclude_recursion: true,
              prevent_recursion: true,
            },
          },
        },
      },
    },
  });
}
