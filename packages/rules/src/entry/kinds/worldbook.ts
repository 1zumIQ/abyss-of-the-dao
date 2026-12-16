import type { RulesEntryKind } from './behavior';
import { entityPatchedResultAsAddition, entityRulesKind } from './entity';

export const worldbookRulesKind: RulesEntryKind<'worldbook'> = {
  ...entityRulesKind('worldbook'),
  patchedResultAsAddition: (content) => entityPatchedResultAsAddition('worldbook', content),
};
