import { characterRequiresPoolInjection } from '@daoyuan/domain/entry-content/facts';
import { isValidCharacterName } from '@daoyuan/domain/mod-content/character-name';

import { entityPatchedResultAsAddition, entityRulesKind } from './entity';
import { characterContentFindings } from './effective';
import type { RulesEntryKind } from './behavior';

export const characterRulesKind: RulesEntryKind<'character'> = {
  ...entityRulesKind('character'),
  patchedResultAsAddition: (content) => entityPatchedResultAsAddition('character', content),
  /** Authoring policy only; shipped schemas continue accepting historical names. */
  nameFindings: (entry) => (
    isValidCharacterName(entry.content.displayName) ? [] : [{
      code: 'character_name_contains_forbidden_character',
      message: 'Character names cannot contain colons or underscores. Enter the name directly; a middle dot is allowed.',
      path: ['content', 'displayName'],
    }]
  ),
  authoringFindings: (entry) => characterContentFindings(entry.content.worldbook),
  requiresCharacterInjection: (entry) => characterRequiresPoolInjection(entry.content),
};
