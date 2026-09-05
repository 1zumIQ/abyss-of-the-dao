import 'server-only';

import { characterNameIssue } from '@/modules/content/domain';

import { defineValidationRule } from '../types';
import { entryLocator, ruleFinding } from './helpers';

export const characterNameRule = defineValidationRule({
  ruleId: 'character.name',
  ruleVersion: '1',
  target: 'entries',
  evaluate(snapshot) {
    return Object.entries(snapshot.draft.data.entries).flatMap(([entryId, entry]) => {
      if (entry.type !== 'character') return [];
      const message = characterNameIssue(entry.content.displayName);
      return message === null ? [] : [ruleFinding(
        'character_name_contains_colon',
        message,
        entryLocator(entryId, '/content/displayName'),
      )];
    });
  },
});
