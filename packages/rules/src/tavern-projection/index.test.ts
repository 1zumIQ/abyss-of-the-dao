import { describe, expect, it } from 'vitest';
import { runRulesetSync } from '@daoyuan/rule-engine/engine';

import { createWorkshopEntryIndexV1 } from '@daoyuan/domain/entry-index';
import {
  WORKSHOP_CONTENT_LIMITS,
  WORKSHOP_CONTENT_NAME_MAX_LENGTH,
} from '@daoyuan/domain/dymod/content-text';
import {
  WORKSHOP_TAVERN_PROTOCOL_LIMITS,
  workshopTavernObservedWorldbookEntrySchemaV2,
} from '@daoyuan/domain/tavern';
import type {
  WorkshopDymodRegexEntryV1,
  WorkshopDymodWorldbookEntryV1,
} from '@daoyuan/domain/dymod/contracts';
import {
  prepareWorkshopDymodTavernProjection,
  projectWorkshopDymodRegexToTavernV1,
  projectWorkshopDymodRegexToTavernV2,
  projectWorkshopDymodWorldbookToLegacyTavernV1Observation,
  projectWorkshopDymodWorldbookToTavernV2,
  tavernInstallabilityCheckRuleset,
  tavernInstallationRuleset,
  type WorkshopDymodTavernInstallabilityInput,
} from './index';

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
  it('allows installable content through the installation gate', () => {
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
  });

  it('keeps author checks and installation failures aligned at the resource boundaries', () => {
    const primary = worldbook();
    primary.keys = ['x'.repeat(WORKSHOP_TAVERN_PROTOCOL_LIMITS.keyword + 1)];
    const secondary = worldbook();
    secondary.secondary_keys = Array.from({ length: WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords + 1 }, () => 'keyword');
    const vectorized = worldbook();
    vectorized.extensions.vectorized = true;
    vectorized.secondary_keys = ['filter'];
    vectorized.keys = primary.keys;
    const worldbookProjection = worldbook();
    worldbookProjection.content = 'x'.repeat(WORKSHOP_TAVERN_PROTOCOL_LIMITS.text + 1);
    const trimStrings = regex();
    trimStrings.trimStrings = ['x'.repeat(WORKSHOP_TAVERN_PROTOCOL_LIMITS.keyword + 1)];
    const regexProjection = regex();
    regexProjection.replaceString = 'x'.repeat(WORKSHOP_TAVERN_PROTOCOL_LIMITS.text + 1);
    const primaryCount = worldbook();
    primaryCount.keys = Array.from({ length: WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords + 1 }, (_, index) => `key-${index}`);
    const secondaryLength = worldbook();
    secondaryLength.secondary_keys = ['x'.repeat(WORKSHOP_TAVERN_PROTOCOL_LIMITS.keyword + 1)];
    const trimCount = regex();
    trimCount.trimStrings = Array.from({ length: WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords + 1 }, (_, index) => `trim-${index}`);

    const cases: readonly [WorkshopDymodTavernInstallabilityInput, string, readonly string[]][] = [
      [{ kind: 'worldbook', content: primary }, 'worldbook_primary_keywords_out_of_range', ['keys', '0']],
      [{ kind: 'character', content: secondary }, 'worldbook_secondary_keywords_out_of_range', ['secondary_keys']],
      [{ kind: 'worldbook', content: vectorized }, 'worldbook_vectorized_secondary_filter_incompatible', ['extensions', 'vectorized']],
      [{ kind: 'worldbook', content: worldbookProjection }, 'worldbook_projection_incompatible', []],
      [{ kind: 'regex', content: trimStrings }, 'regex_trim_strings_out_of_range', ['trimStrings', '0']],
      [{ kind: 'regex', content: regexProjection }, 'regex_projection_incompatible', []],
      [{ kind: 'worldbook', content: primaryCount }, 'worldbook_primary_keywords_out_of_range', ['keys']],
      [{ kind: 'character', content: secondaryLength }, 'worldbook_secondary_keywords_out_of_range', ['secondary_keys', '0']],
      [{ kind: 'regex', content: trimCount }, 'regex_trim_strings_out_of_range', ['trimStrings']],
    ];
    for (const [input, code, path] of cases) {
      const facts = prepareWorkshopDymodTavernProjection(input);
      const checked = runRulesetSync(tavernInstallabilityCheckRuleset, facts);
      const findings = checked.results.flatMap((rule) => rule.findings);
      expect(findings).toEqual([expect.objectContaining({ code, path })]);
      if (['keys', 'secondary_keys', 'trimStrings'].includes(path[0])) {
        // The author-facing finding states the limits it enforces; the interpolated values are the behaviour.
        expect(findings[0]?.message).toContain(
          `${WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords} items and ${WORKSHOP_TAVERN_PROTOCOL_LIMITS.keyword} characters per item`,
        );
      }
      expect(checked.summary).toMatchObject({ errorCount: 1, gate: 'blocked' });
      const project = () => input.kind === 'regex'
        ? projectWorkshopDymodRegexToTavernV2(input.content, marker, input.content.id, true)
        : projectWorkshopDymodWorldbookToTavernV2(input.content, marker, true);
      expect(project).toThrow(expect.objectContaining({ findings }));
    }
  });

  it('applies one keyword constraint to upload, install, observation and the runtime index', () => {
    const atLimit = Array.from(
      { length: WORKSHOP_CONTENT_LIMITS.keywords },
      (_, index) => `${index}`.padEnd(WORKSHOP_CONTENT_LIMITS.keyword, '键'),
    );
    const cases = [
      { keys: atLimit, admitted: true },
      { keys: [...atLimit, 'extra'], admitted: false },
      { keys: ['键'.repeat(WORKSHOP_CONTENT_LIMITS.keyword + 1)], admitted: false },
    ];
    const baseline = { ...projectWorkshopDymodWorldbookToTavernV2(worldbook(), marker, true), uid: 0 };
    for (const { keys, admitted } of cases) {
      const source = worldbook();
      source.keys = keys;
      // Upload: authoring validation and publication run this installability gate.
      const uploadable = runRulesetSync(
        tavernInstallabilityCheckRuleset,
        prepareWorkshopDymodTavernProjection({ kind: 'worldbook', content: source }),
      ).summary.gate === 'passed';
      // Install: the Tavern write projection.
      let installed: ReturnType<typeof projectWorkshopDymodWorldbookToTavernV2> | null = null;
      try {
        installed = projectWorkshopDymodWorldbookToTavernV2(source, marker, true);
      } catch {
        installed = null;
      }
      // Read back and runtime index over the same keywords.
      const observable = workshopTavernObservedWorldbookEntrySchemaV2.safeParse({
        ...baseline,
        strategy: { ...baseline.strategy, keys },
      }).success;
      let indexable = true;
      try {
        createWorkshopEntryIndexV1({
          revision: 1,
          workshopOrigin: 'https://workshop.example',
          entries: [{
            packageId: `mod:pub_v1_${'a'.repeat(32)}.snow`,
            packageDisplayName: '雪境奇谭',
            version: '1.0.0',
            entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abc',
            kind: 'worldbook',
            displayName: '雪境',
            primaryKeys: keys,
          }],
        });
      } catch {
        indexable = false;
      }

      expect({ uploadable, installed: installed !== null, observable, indexable }).toEqual({
        uploadable: admitted,
        installed: admitted,
        observable: admitted,
        indexable: admitted,
      });
    }
  });

  it('projects full-capacity authored names through the installation gate', () => {
    const name = '名'.repeat(WORKSHOP_CONTENT_NAME_MAX_LENGTH);
    const worldbookSource = worldbook();
    worldbookSource.comment = name;
    worldbookSource.extensions.outlet_name = name;
    worldbookSource.extensions.group = name;
    worldbookSource.extensions.automation_id = name;
    const regexSource = { ...regex(), scriptName: name };

    for (const input of [
      { kind: 'worldbook', content: worldbookSource },
      { kind: 'regex', content: regexSource },
    ] as const) {
      expect(runRulesetSync(
        tavernInstallationRuleset,
        prepareWorkshopDymodTavernProjection(input),
      ).summary.gate).toBe('passed');
    }
    expect(projectWorkshopDymodWorldbookToTavernV2(worldbookSource, marker, true))
      .toMatchObject({ name: marker, outletName: name, group: name, automationId: name });
    expect(projectWorkshopDymodRegexToTavernV2(regexSource, marker, regexSource.id, true))
      .toMatchObject({ scriptName: marker });
  });

  it('preserves authored content and activation settings in the Tavern projection', () => {
    expect(projectWorkshopDymodWorldbookToTavernV2(
      worldbook(),
      marker,
      false,
    )).toMatchObject({
      name: marker,
      enabled: false,
      content: 'Content',
      strategy: { keys: ['example'] },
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
      findRegex: '/example/gu',
      replaceString: 'replacement',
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
      projectWorkshopDymodWorldbookToTavernV2(source, marker, true),
    )).toBeNull();
  });

  it('recognizes only the historical default group shape as a V1 source', () => {
    const source = worldbook();
    expect(projectWorkshopDymodWorldbookToLegacyTavernV1Observation(
      source,
      projectWorkshopDymodWorldbookToTavernV2(source, marker, true),
    )).toMatchObject({
      group: '',
      groupOverride: false,
      groupWeight: 100,
      useGroupScoring: 'same_as_global',
    });

    source.extensions.automation_id = 'current-only';
    expect(projectWorkshopDymodWorldbookToLegacyTavernV1Observation(
      source,
      projectWorkshopDymodWorldbookToTavernV2(source, marker, true),
    )).toBeNull();
  });

  it('normalizes inactive secondary keys without changing selective behavior', () => {
    const source = worldbook();
    source.selective = false;
    source.secondary_keys = ['must remain inactive'];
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

  it('accepts exact resource boundaries and current Regex substitution modes', () => {
    const worldbookSource = worldbook();
    worldbookSource.keys = Array.from(
      { length: WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords },
      () => 'x'.repeat(WORKSHOP_TAVERN_PROTOCOL_LIMITS.keyword),
    );

    expect(projectWorkshopDymodWorldbookToTavernV2(worldbookSource, marker, true).strategy.keys)
      .toHaveLength(WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords);

    const regexSource = regex();
    regexSource.substituteRegex = 2;
    expect(() => projectWorkshopDymodRegexToTavernV1(
      regexSource,
      marker,
      regexSource.id,
      true,
    )).toThrow(TypeError);
    expect(projectWorkshopDymodRegexToTavernV2(
      regexSource,
      marker,
      regexSource.id,
      true,
    )).toMatchObject({ substituteRegex: 2 });
  });
});
