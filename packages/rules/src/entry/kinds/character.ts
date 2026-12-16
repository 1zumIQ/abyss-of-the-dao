import { characterRequiresPoolInjection } from '@daoyuan/domain/entry-content/facts';
import { isValidCharacterName } from '@daoyuan/domain/mod-content/character-name';

import { entityPatchedResultAsAddition, entityRulesKind } from './entity';
import type { AuthoringEntryFinding, RulesEntryKind } from './behavior';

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
  authoringFindings: (entry) => {
    const { worldbook } = entry.content;
    if (!worldbook.enabled) return [];
    const findings: AuthoringEntryFinding[] = [];
    if (
      !worldbook.constant
      && !worldbook.extensions.vectorized
      && !worldbook.keys.some((key) => key.trim().length > 0)
    ) {
      findings.push({
        code: 'character_keyword_trigger_requires_primary_keyword',
        message: 'Enabled keyword-triggered Characters require at least one primary keyword.',
        path: ['content', 'worldbook', 'keys'],
      });
    }
    if (worldbook.content.trim().length === 0) {
      findings.push({
        code: 'character_body_required',
        message: 'Enabled Characters require non-whitespace body content.',
        path: ['content', 'worldbook', 'content'],
      });
    }
    return findings;
  },
  requiresCharacterInjection: (entry) => characterRequiresPoolInjection(entry.content),
};
