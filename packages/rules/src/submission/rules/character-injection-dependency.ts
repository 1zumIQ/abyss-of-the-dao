import 'server-only';

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { defineRule } from '@daoyuan/rule-engine/engine';

import type {
  ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import type {
  ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';

import { packageLocator, ruleFinding } from '../findings';

export const characterInjectionDependencyRule = defineRule<
  ValidationSnapshotDataV3,
  ValidationRuleFindingV1
>({
  ruleId: 'character.injection-dependency',
  ruleVersion: '1',
  target: 'relations',
  evaluate(snapshot) {
    const { entries, dependencies } = snapshot.draft.data;
    const hasEnabledCharacter = Object.values(entries).some((entry) => (
      entry.type === 'character' && entry.content.worldbook.enabled === true
    ));
    if (!hasEnabledCharacter || Object.hasOwn(
      dependencies,
      WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
    )) {
      return [];
    }

    return [ruleFinding(
      'character_injection_dependency_required',
      'Enabled character entries require the Workshop character-pool injection component. Add it as a direct dependency under Dependencies and conflicts, then select an available version or version range.',
      packageLocator('/dependencies'),
    )];
  },
});
