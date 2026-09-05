import { describe, expect, it } from 'vitest';
import { runRulesetSync } from '@daoyuan/rule-engine/engine';

import { WORKSHOP_TAVERN_PROTOCOL_LIMITS } from '../workshop-tavern';
import type {
  WorkshopDymodRegexEntryV1,
  WorkshopDymodWorldbookEntryV1,
} from './contracts';
import {
  inspectWorkshopDymodTavernInstallability,
  prepareWorkshopDymodTavernProjection,
  projectWorkshopDymodRegexToTavernV1,
  projectWorkshopDymodRegexToTavernV2,
  projectWorkshopDymodWorldbookToLegacyTavernV1Observation,
  projectWorkshopDymodWorldbookToTavernV2,
  tavernInstallabilityCheckRuleset,
  tavernInstallabilityRule,
  tavernInstallationRuleset,
  type WorkshopDymodTavernInstallabilityInput,
} from './tavern-projector';

const marker = '[MOD][Example][1.0.0][mod:example#aaaaaaaaaaaaaaaa]'
  + '[entry_01890d57-02d8-7cc1-98a1-123456789abc]';

function worldbook(): WorkshopDymodWorldbookEntryV1 {
  return {
    id: 1,
    keys: ['example'],
    secondary_keys: [],
    comment: 'Example',
    content: 'Content',
    constant: false,
    selective: true,
    insertion_order: 100,
    enabled: true,
    position: 'before_char',
    use_regex: true,
    extensions: {
      position: 0,
      exclude_recursion: false,
      display_index: 0,
      probability: 100,
      useProbability: true,
      depth: 4,
      selectiveLogic: 0,
      outlet_name: '',
      group: '',
      group_override: false,
      group_weight: 100,
      prevent_recursion: false,
      delay_until_recursion: true,
      scan_depth: null,
      match_whole_words: null,
      use_group_scoring: false,
      case_sensitive: null,
      automation_id: '',
      role: 0,
      vectorized: false,
      sticky: null,
      cooldown: null,
      delay: null,
      match_persona_description: false,
      match_character_description: false,
      match_character_personality: false,
      match_character_depth_prompt: false,
      match_scenario: false,
      match_creator_notes: false,
      triggers: [],
      ignore_budget: false,
    },
  };
}

function regex(): WorkshopDymodRegexEntryV1 {
  return {
    id: '550e8400-e29b-41d4-a716-446655440000',
    scriptName: 'Example',
    disabled: false,
    runOnEdit: false,
    findRegex: '/example/gu',
    trimStrings: [],
    replaceString: 'replacement',
    placement: [1, 2],
    substituteRegex: 0,
    minDepth: null,
    maxDepth: null,
    markdownOnly: false,
    promptOnly: false,
  };
}

describe('Workshop DYM Tavern projection', () => {
  it('registers the same Tavern rule for checking and installation', () => {
    expect(tavernInstallabilityCheckRuleset.rules).toMatchObject([{
      definition: tavernInstallabilityRule,
      severity: 'error',
    }]);
    expect(tavernInstallationRuleset.rules).toMatchObject([{
      definition: tavernInstallabilityRule,
      severity: 'error',
    }]);
    expect(tavernInstallationRuleset.rules[0].definition)
      .toBe(tavernInstallabilityCheckRuleset.rules[0].definition);

    const source = worldbook();
    const facts = prepareWorkshopDymodTavernProjection({
      kind: 'character',
      content: source,
    });
    expect(runRulesetSync(tavernInstallationRuleset, facts)).toMatchObject({
      results: [{
        ruleId: 'tavern.installability',
        ruleVersion: '1',
        severity: 'error',
        findings: [],
      }],
      summary: { gate: 'passed' },
    });
    expect(facts.target.success).toBe(true);
    if (facts.target.success) {
      expect(projectWorkshopDymodWorldbookToTavernV2(source, marker, true))
        .toEqual({ ...facts.target.data, name: marker, enabled: true });
    }
  });

  it('preserves all six diagnostics across the rule, inspector, and projector', () => {
    const primary = worldbook();
    primary.keys = ['x'.repeat(4_097)];
    const secondary = worldbook();
    secondary.secondary_keys = Array.from({ length: 257 }, () => 'keyword');
    const vectorized = worldbook();
    vectorized.extensions.vectorized = true;
    vectorized.secondary_keys = ['filter'];
    vectorized.keys = primary.keys;
    const worldbookProjection = worldbook();
    worldbookProjection.content = 'x'.repeat(WORKSHOP_TAVERN_PROTOCOL_LIMITS.text + 1);
    const trimStrings = regex();
    trimStrings.trimStrings = ['x'.repeat(4_097)];
    const regexProjection = regex();
    regexProjection.replaceString = 'x'.repeat(WORKSHOP_TAVERN_PROTOCOL_LIMITS.text + 1);

    const cases: readonly Readonly<{
      input: WorkshopDymodTavernInstallabilityInput;
      code: string;
      path: readonly string[];
      message?: string;
    }>[] = [
      {
        input: { kind: 'worldbook', content: primary },
        code: 'worldbook_primary_keywords_out_of_range',
        path: ['keys', '0'],
      },
      {
        input: { kind: 'character', content: secondary },
        code: 'worldbook_secondary_keywords_out_of_range',
        path: ['secondary_keys'],
      },
      {
        input: { kind: 'worldbook', content: vectorized },
        code: 'worldbook_vectorized_secondary_filter_incompatible',
        path: ['extensions', 'vectorized'],
      },
      {
        input: { kind: 'worldbook', content: worldbookProjection },
        code: 'worldbook_projection_incompatible',
        path: [],
        message: '世界书内容不能由当前 Tavern 安装契约表示。',
      },
      {
        input: { kind: 'regex', content: trimStrings },
        code: 'regex_trim_strings_out_of_range',
        path: ['trimStrings', '0'],
      },
      {
        input: { kind: 'regex', content: regexProjection },
        code: 'regex_projection_incompatible',
        path: [],
        message: 'Regex 内容不能由当前 Tavern 安装契约表示。',
      },
    ];
    for (const { input, ...expectedFinding } of cases) {
      const facts = prepareWorkshopDymodTavernProjection(input);
      const inspected = inspectWorkshopDymodTavernInstallability(input);
      expect(inspected).toEqual([expect.objectContaining(expectedFinding)]);
      for (const ruleset of [tavernInstallabilityCheckRuleset, tavernInstallationRuleset]) {
        const result = runRulesetSync(ruleset, facts);
        expect(result.results.flatMap(({ findings }) => findings)).toEqual(inspected);
        expect(result.summary).toMatchObject({ errorCount: 1, gate: 'blocked' });
      }
      const project = () => input.kind === 'regex'
        ? projectWorkshopDymodRegexToTavernV2(input.content, marker, input.content.id, true)
        : projectWorkshopDymodWorldbookToTavernV2(input.content, marker, true);
      expect(project).toThrow(expect.objectContaining({ findings: inspected }));
    }
  });

  it('preserves every field available in the normalized Tavern API', () => {
    expect(projectWorkshopDymodWorldbookToTavernV2(
      worldbook(),
      marker,
      false,
    )).toMatchObject({
      name: marker,
      enabled: false,
      recursion: { delayUntil: 1 },
    });
    expect(projectWorkshopDymodRegexToTavernV1(
      regex(),
      marker,
      '123e4567-e89b-42d3-a456-426614174000',
      true,
    )).toMatchObject({
      scriptName: marker,
      enabled: true,
      source: { userInput: true, aiOutput: true },
    });
  });

  it('ignores lossless display indexes when projecting Tavern behavior', () => {
    const source = worldbook();
    source.extensions.display_index = 12;

    expect(projectWorkshopDymodWorldbookToTavernV2(
      source,
      marker,
      true,
    )).toEqual(projectWorkshopDymodWorldbookToTavernV2(
      worldbook(),
      marker,
      true,
    ));
  });

  it('projects every hidden field supported by the actual JS-Slash-Runner writer', () => {
    const source = worldbook();
    source.extensions.position = 7;
    source.position = 'after_char';
    source.extensions.outlet_name = 'after-response';
    source.extensions.group = 'weighted-group';
    source.extensions.group_override = true;
    source.extensions.group_weight = 250;
    source.extensions.use_group_scoring = true;
    source.extensions.match_whole_words = true;
    source.extensions.case_sensitive = false;
    source.extensions.automation_id = 'scene-transition';
    source.extensions.match_persona_description = true;
    source.extensions.match_character_description = true;
    source.extensions.match_character_personality = true;
    source.extensions.match_character_depth_prompt = true;
    source.extensions.match_scenario = true;
    source.extensions.match_creator_notes = true;
    source.extensions.triggers = ['normal', 'swipe'];
    source.extensions.ignore_budget = true;

    expect(inspectWorkshopDymodTavernInstallability({
      kind: 'worldbook',
      content: source,
    })).toEqual([]);
    expect(projectWorkshopDymodWorldbookToTavernV2(
      source,
      marker,
      true,
    )).toMatchObject({
      position: { type: 'outlet' },
      outletName: 'after-response',
      group: 'weighted-group',
      groupOverride: true,
      groupWeight: 250,
      useGroupScoring: true,
      matchWholeWords: true,
      caseSensitive: false,
      automationId: 'scene-transition',
      matchPersonaDescription: true,
      matchCharacterDescription: true,
      matchCharacterPersonality: true,
      matchCharacterDepthPrompt: true,
      matchScenario: true,
      matchCreatorNotes: true,
      triggers: ['normal', 'swipe'],
      ignoreBudget: true,
    });
    expect(projectWorkshopDymodWorldbookToLegacyTavernV1Observation(
      source,
      marker,
      true,
    )).toBeNull();
  });

  it('recognizes only the historical default group shape as a V1 source', () => {
    expect(projectWorkshopDymodWorldbookToLegacyTavernV1Observation(
      worldbook(),
      marker,
      true,
    )).toMatchObject({
      group: '',
      groupOverride: false,
      groupWeight: 100,
      useGroupScoring: 'same_as_global',
    });

    const source = worldbook();
    source.extensions.automation_id = 'current-only';
    expect(projectWorkshopDymodWorldbookToLegacyTavernV1Observation(
      source,
      marker,
      true,
    )).toBeNull();
  });

  it('normalizes inactive secondary keys without changing selective behavior', () => {
    const source = worldbook();
    source.selective = false;
    source.secondary_keys = ['must remain inactive'];

    expect(inspectWorkshopDymodTavernInstallability({
      kind: 'worldbook',
      content: source,
    })).toEqual([]);
    expect(projectWorkshopDymodWorldbookToTavernV2(
      source,
      marker,
      true,
    )).toMatchObject({
      strategy: {
        type: 'selective',
        keys: ['example'],
        keysSecondary: { logic: 'and_any', keys: [] },
      },
    });
  });

  it('keeps constant activation dominant over the mutually exclusive vector mode', () => {
    const source = worldbook();
    source.constant = true;
    source.secondary_keys = ['inactive while constant'];
    source.extensions.vectorized = true;

    expect(inspectWorkshopDymodTavernInstallability({
      kind: 'worldbook',
      content: source,
    })).toEqual([]);
    expect(projectWorkshopDymodWorldbookToTavernV2(
      source,
      marker,
      true,
    )).toMatchObject({
      strategy: {
        type: 'constant',
        keysSecondary: { logic: 'and_any', keys: [] },
      },
    });
  });

  it('rejects a vector strategy whose active secondary filter cannot be written', () => {
    const source = worldbook();
    source.secondary_keys = ['required filter'];
    source.extensions.vectorized = true;

    expect(inspectWorkshopDymodTavernInstallability({
      kind: 'worldbook',
      content: source,
    })).toEqual([{
      code: 'worldbook_vectorized_secondary_filter_incompatible',
      path: ['extensions', 'vectorized'],
      message: '语义匹配与非空次关键词过滤不能由当前 Tavern 安装契约同时表示。',
    }]);
    expect(() => projectWorkshopDymodWorldbookToTavernV2(
      source,
      marker,
      true,
    )).toThrow(expect.objectContaining({
      findings: [expect.objectContaining({
        code: 'worldbook_vectorized_secondary_filter_incompatible',
      })],
    }));
  });

  it('returns structured findings from the current target resource limits', () => {
    const primary = worldbook();
    primary.keys = Array.from({ length: 257 }, (_, index) => `key-${index}`);
    expect(inspectWorkshopDymodTavernInstallability({
      kind: 'worldbook',
      content: primary,
    })).toEqual([{
      code: 'worldbook_primary_keywords_out_of_range',
      path: ['keys'],
      message: '世界书主关键词最多 256 项，且每项最多 4096 个字符。',
    }]);

    const secondary = worldbook();
    secondary.secondary_keys = ['x'.repeat(4_097)];
    expect(inspectWorkshopDymodTavernInstallability({
      kind: 'character',
      content: secondary,
    })).toEqual([{
      code: 'worldbook_secondary_keywords_out_of_range',
      path: ['secondary_keys', '0'],
      message: '世界书次关键词最多 256 项，且每项最多 4096 个字符。',
    }]);

    const trimStrings = regex();
    trimStrings.trimStrings = Array.from(
      { length: 257 },
      (_, index) => `trim-${index}`,
    );
    expect(inspectWorkshopDymodTavernInstallability({
      kind: 'regex',
      content: trimStrings,
    })).toEqual([{
      code: 'regex_trim_strings_out_of_range',
      path: ['trimStrings'],
      message: 'Regex trimStrings 最多 256 项，且每项最多 4096 个字符。',
    }]);
  });

  it('accepts exact resource boundaries and current Regex substitution modes', () => {
    const worldbookSource = worldbook();
    worldbookSource.keys = Array.from(
      { length: 256 },
      () => 'x'.repeat(4_096),
    );
    expect(inspectWorkshopDymodTavernInstallability({
      kind: 'worldbook',
      content: worldbookSource,
    })).toEqual([]);

    const regexSource = regex();
    regexSource.substituteRegex = 2;
    expect(inspectWorkshopDymodTavernInstallability({
      kind: 'regex',
      content: regexSource,
    })).toEqual([]);
    expect(() => projectWorkshopDymodRegexToTavernV1(
      regexSource,
      marker,
      regexSource.id,
      true,
    )).toThrow('Tavern Regex V1');
    expect(projectWorkshopDymodRegexToTavernV2(
      regexSource,
      marker,
      regexSource.id,
      true,
    )).toMatchObject({ substituteRegex: 2 });
  });
});
