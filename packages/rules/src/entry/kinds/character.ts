import { isValidCharacterName } from '@daoyuan/domain/mod-content/character-name';

import { entityRulesKind } from './entity';
import type { RulesEntryKind } from './behavior';

export const characterRulesKind: RulesEntryKind<'character'> = {
  ...entityRulesKind('character'),
  /** Authoring policy only; shipped schemas continue accepting historical names. */
  nameFindings: (entry) => (
    isValidCharacterName(entry.content.displayName) ? [] : [{
      code: 'character_name_contains_forbidden_character',
      message: 'Character names cannot contain colons or underscores. Enter the name directly; a middle dot is allowed.',
      path: ['content', 'displayName'],
    }]
  ),
  requiresCharacterInjection: (entry) => entry.content.worldbook.enabled === true,
};
