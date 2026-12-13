import { describe, expect, it } from 'vitest';

import {
  authoringTavernInstallabilityBinding,
  characterAuthoringRule,
  characterNameRule,
  scriptCodeRule,
} from '@daoyuan/rules/entry';

import { activeWorkshopValidationRuleset } from './index';
import { characterInjectionDependencyRule } from './rules';

/**
 * The ordered `ruleId@ruleVersion:severity` list each ruleset ID runs. Validation
 * persists runs under the ruleset ID and reuses or marks them stale by that ID
 * alone, so an entry never changes once merged: a different list takes a new
 * ruleset ID and a new entry.
 */
const RULE_LISTS_BY_RULESET_VERSION: Readonly<Record<string, readonly string[]>> = {
  // The Production list. Preview also ran injection rule v2 under this ID after #682.
  '2026-11-05.v1': [
    'submission.schema@3:error',
    'character.name@1:error',
    'character.authoring@1:error',
    'character.injection-dependency@1:error',
    'tavern.installability@1:error',
    'script.code@1:warning',
    'package.identity-semver@1:error',
    'relations.graph@3:error',
    'resources.references@1:error',
    'archive.submission-closure@3:error',
    'archive.payload-limits@1:error',
    'resources.unused-assets@1:warning',
  ],
  '2026-11-22.v1': [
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
  ],
  '2026-12-13.v1': [
    'submission.schema@3:error',
    'character.name@1:error',
    'character.authoring@1:error',
    'character.injection-dependency@2:error',
    'tavern.installability@1:error',
    'script.code@1:warning',
    'package.identity-semver@1:error',
    'relations.graph@3:error',
    'resources.references@2:error',
    'archive.submission-closure@3:error',
    'archive.payload-limits@1:error',
    'resources.unused-assets@1:warning',
  ],
};

describe('active Workshop submission ruleset', () => {
  it('runs the rule list recorded for its ruleset version', () => {
    expect(activeWorkshopValidationRuleset.rules.map(({ definition, severity }) => (
      `${definition.ruleId}@${definition.ruleVersion}:${severity}`
    ))).toEqual(RULE_LISTS_BY_RULESET_VERSION[activeWorkshopValidationRuleset.rulesetVersion]);
  });

  it('shares entry rule definitions with authoring validation', () => {
    expect(activeWorkshopValidationRuleset.rules[1].definition).toBe(characterNameRule);
    expect(activeWorkshopValidationRuleset.rules[2].definition).toBe(characterAuthoringRule);
    expect(activeWorkshopValidationRuleset.rules[3].definition)
      .toBe(characterInjectionDependencyRule);
    expect(activeWorkshopValidationRuleset.rules[4].definition)
      .toBe(authoringTavernInstallabilityBinding.rule);
    expect(activeWorkshopValidationRuleset.rules[5].definition).toBe(scriptCodeRule);
  });
});
