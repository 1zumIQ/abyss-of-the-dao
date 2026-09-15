import {
  tavernInstallabilityRule,
  tavernInstallationRuleset,
} from '@daoyuan/catalog/embed/protocol/workshop-dymod/tavern-projector';
import { runRulesetSync } from '@daoyuan/rule-engine/engine';
import { describe, expect, it } from 'vitest';

import type { DraftEntryV1 } from './draft';
import {
  authoringTavernInstallabilityBinding,
  characterNameRule,
  editorEntryRuleset,
  entryContentSchemaRule,
  tavernJsonImportEntryRuleset,
} from './entry-rules';

function regexEntry(): Extract<DraftEntryV1, { type: 'regex' }> {
  return {
    type: 'regex',
    content: {
      id: '550e8400-e29b-41d4-a716-446655440000',
      scriptName: '替换',
      disabled: false,
      runOnEdit: false,
      findRegex: 'x',
      trimStrings: [],
      replaceString: 'y',
      placement: [1],
      substituteRegex: 0,
      minDepth: null,
      maxDepth: null,
      markdownOnly: false,
      promptOnly: false,
    },
  };
}

function worldbookEntry(
  extensions: Partial<Extract<DraftEntryV1, { type: 'worldbook' }>['content']['worldbook']['extensions']> = {},
): Extract<DraftEntryV1, { type: 'worldbook' }> {
  return {
    type: 'worldbook',
    content: {
      displayName: '雪境',
      images: [],
      worldbook: {
        id: 0,
        keys: ['雪'],
        secondary_keys: [],
        comment: '雪境',
        content: '冰天雪地',
        constant: false,
        selective: false,
        insertion_order: 100,
        enabled: true,
        position: 'before_char',
        use_regex: true,
        extensions: {
          position: 0,
          exclude_recursion: true,
          display_index: 0,
          probability: 100,
          useProbability: true,
          depth: 4,
          selectiveLogic: 0,
          outlet_name: '',
          group: '',
          group_override: false,
          group_weight: 100,
          prevent_recursion: true,
          delay_until_recursion: false,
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
          ...extensions,
        },
      },
    },
  };
}

describe('authoring entry rulesets', () => {
  it('registers shared rules with explicit authoring and installation selections', () => {
    expect(authoringTavernInstallabilityBinding.rule).toBe(tavernInstallabilityRule);
    for (const ruleset of [editorEntryRuleset, tavernJsonImportEntryRuleset]) {
      expect(ruleset.rules.find(({ definition }) => (
        definition.ruleId === tavernInstallabilityRule.ruleId
      ))?.definition).toBe(tavernInstallabilityRule);
      expect(ruleset.rules.find(({ definition }) => (
        definition.ruleId === entryContentSchemaRule.ruleId
      ))?.definition).toBe(entryContentSchemaRule);
    }
    expect(editorEntryRuleset.rules.some(({ definition }) => (
      definition === characterNameRule
    ))).toBe(true);
    expect(tavernInstallationRuleset.rules.some(({ definition }) => (
      definition.ruleId === characterNameRule.ruleId
    ))).toBe(false);
  });

  it('changes only schema severity between editor and import stages', () => {
    const entry = regexEntry();
    entry.content.maxDepth = 10_000;
    const editor = runRulesetSync(editorEntryRuleset, entry);
    const imported = runRulesetSync(tavernJsonImportEntryRuleset, entry);

    expect(editor.summary).toMatchObject({ errorCount: 1, gate: 'blocked' });
    expect(imported.summary).toMatchObject({ warningCount: 1, gate: 'passed' });
    const editorSchema = editor.results.find((rule) => rule.ruleId === 'entry.content_schema');
    const importSchema = imported.results.find((rule) => rule.ruleId === 'entry.content_schema');
    expect(importSchema?.findings).toEqual(editorSchema?.findings);
    expect(importSchema?.findings[0]).toMatchObject({ path: ['content', 'maxDepth'] });
  });

  it('retains shared Tavern failure identity and authoring field locations', () => {
    const entry = regexEntry();
    entry.content.trimStrings = Array.from({ length: 257 }, (_, index) => `trim-${index}`);
    for (const ruleset of [editorEntryRuleset, tavernJsonImportEntryRuleset]) {
      const result = runRulesetSync(ruleset, entry);
      expect(result.summary).toMatchObject({ errorCount: 1, gate: 'blocked' });
      expect(result.results.find((rule) => rule.ruleId === 'tavern.installability'))
        .toMatchObject({
          ruleVersion: '1',
          severity: 'error',
          findings: [{
            code: 'regex_trim_strings_out_of_range',
            path: ['content', 'trimStrings'],
          }],
        });
    }
  });

  it('emits non-blocking warning when an entry has recursive activation enabled', () => {
    // 1. Both true -> no recursion warning, passes gate
    const safeEntry = worldbookEntry({ exclude_recursion: true, prevent_recursion: true });
    const safeResult = runRulesetSync(editorEntryRuleset, safeEntry);
    expect(safeResult.results.find((rule) => rule.ruleId === 'entry.recursion_activation')?.findings).toEqual([]);
    expect(safeResult.summary).toMatchObject({ errorCount: 0, warningCount: 0, gate: 'passed' });

    // 2. prevent_recursion is false -> warning points to prevent_recursion
    const outgoingEntry = worldbookEntry({ exclude_recursion: true, prevent_recursion: false });
    const outgoingResult = runRulesetSync(editorEntryRuleset, outgoingEntry);
    expect(outgoingResult.summary).toMatchObject({ errorCount: 0, warningCount: 1, gate: 'passed' });
    expect(outgoingResult.results.find((rule) => rule.ruleId === 'entry.recursion_activation')).toMatchObject({
      severity: 'warning',
      findings: [{
        code: 'entry_recursion_activation_enabled',
        message: '该条目开启了递归激活，请检查并确认。',
        path: ['content', 'worldbook', 'extensions', 'prevent_recursion'],
      }],
    });

    // 3. exclude_recursion is false -> warning points to exclude_recursion
    const incomingEntry = worldbookEntry({ exclude_recursion: false, prevent_recursion: true });
    const incomingResult = runRulesetSync(editorEntryRuleset, incomingEntry);
    expect(incomingResult.summary).toMatchObject({ errorCount: 0, warningCount: 1, gate: 'passed' });
    expect(incomingResult.results.find((rule) => rule.ruleId === 'entry.recursion_activation')).toMatchObject({
      severity: 'warning',
      findings: [{
        code: 'entry_recursion_activation_enabled',
        message: '该条目开启了递归激活，请检查并确认。',
        path: ['content', 'worldbook', 'extensions', 'exclude_recursion'],
      }],
    });

    // 4. regex entries do not emit recursion warning
    const regex = regexEntry();
    const regexResult = runRulesetSync(editorEntryRuleset, regex);
    expect(regexResult.results.find((rule) => rule.ruleId === 'entry.recursion_activation')?.findings).toEqual([]);

    // 5. tavernJsonImportEntryRuleset does not include the recursion warning rule
    expect(tavernJsonImportEntryRuleset.rules.some(({ definition }) => (
      definition.ruleId === 'entry.recursion_activation'
    ))).toBe(false);
  });
});
