import 'server-only';

import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from '@daoyuan/catalog/embed/protocol/workshop-character-regex-contract';
import { defineRule } from '@daoyuan/rule-engine/engine';

import type {
  ValidationRuleFindingV1,
  ValidationSnapshotDataV2,
} from '@/modules/validation/domain';

import { packageLocator, ruleFinding } from './helpers';

export const characterInjectionDependencyRule = defineRule<
  ValidationSnapshotDataV2,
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
      '启用的角色条目需要「Workshop 角色池注入」组件才能参与角色池。请到「依赖与冲突」将该组件直接添加为依赖，并选择可用版本或版本范围。',
      packageLocator('/dependencies'),
    )];
  },
});
