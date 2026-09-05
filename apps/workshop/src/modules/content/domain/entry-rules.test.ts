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
});
