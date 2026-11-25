import 'server-only';

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/domain/tavern/character-regex-contract';
import { defineRule } from '@daoyuan/rule-engine/engine';

import type {
  ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import type {
  ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';

import { rulesEntryKind } from '../../entry/kinds';
import { packageLocator, ruleFinding } from '../findings';

export const characterInjectionDependencyRule = defineRule<
  ValidationSnapshotDataV3,
  ValidationRuleFindingV1
>({
  ruleId: 'character.injection-dependency',
  ruleVersion: '2',
  target: 'relations',
  evaluate(snapshot) {
    const { entries, dependencies } = snapshot.draft.data;
    const requiresInjection = Object.values(entries).some((entry) => (
      rulesEntryKind(entry.type).requiresCharacterInjection?.(entry) === true
    ));
    if (!requiresInjection || Object.hasOwn(
      dependencies,
      WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.componentIds.workshop,
    )) {
      return [];
    }

    return [ruleFinding(
      'character_injection_dependency_required',
      'Characters enabled for beauty rankings or automatic encounters require the Workshop character-pool injection component. Add it as a direct dependency under Dependencies and conflicts, then select an available version or version range.',
      packageLocator('/dependencies'),
    )];
  },
});
