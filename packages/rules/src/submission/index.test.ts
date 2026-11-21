import { describe, expect, it } from 'vitest';

import {
  authoringTavernInstallabilityBinding,
  characterAuthoringRule,
  characterNameRule,
  scriptCodeRule,
} from '@daoyuan/rules/entry';

import { activeWorkshopValidationRuleset } from './index';
import { characterInjectionDependencyRule } from './rules';

describe('active Workshop submission ruleset', () => {
  it('preserves the active author selection and shares entry rule definitions', () => {
    expect(activeWorkshopValidationRuleset.rulesetVersion).toBe('2026-11-05.v1');
    expect(activeWorkshopValidationRuleset.rules.map(({ definition, severity }) => (
      `${definition.ruleId}@${definition.ruleVersion}:${severity}`
    ))).toEqual([
      'submission.schema@3:error',
      'character.name@1:error',
      'character.authoring@1:error',
      'character.injection-dependency@2:error',
      'tavern.installability@1:error',
      'script.code@1:warning',
      'package.identity-semver@1:error',
      'relations.graph@3:error',
      'resources.references@1:error',
      'archive.submission-closure@3:error',
      'archive.payload-limits@1:error',
      'resources.unused-assets@1:warning',
    ]);
    expect(activeWorkshopValidationRuleset.rules[1].definition).toBe(characterNameRule);
    expect(activeWorkshopValidationRuleset.rules[2].definition).toBe(characterAuthoringRule);
    expect(activeWorkshopValidationRuleset.rules[3].definition)
      .toBe(characterInjectionDependencyRule);
    expect(activeWorkshopValidationRuleset.rules[4].definition)
      .toBe(authoringTavernInstallabilityBinding.rule);
    expect(activeWorkshopValidationRuleset.rules[5].definition).toBe(scriptCodeRule);
  });
});
