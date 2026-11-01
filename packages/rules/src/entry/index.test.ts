import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';

import { WORKSHOP_TAVERN_PROTOCOL_LIMITS } from '@daoyuan/domain/tavern';
import { runRulesetSync } from '@daoyuan/rule-engine/engine';
import { describe, expect, it } from 'vitest';

import type { DraftEntryV1 } from '@daoyuan/domain/mod-content/draft';
import {
  WORKSHOP_SCRIPT_CODE_MAX_NESTING,
  editorEntryRuleset,
  tavernJsonImportEntryRuleset,
} from './index';
import type { WorkshopDraftEntry } from '@daoyuan/domain/entry-content';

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

function scriptEntry(content: string): Extract<WorkshopDraftEntry, { type: 'script' }> {
  return {
    type: 'script',
    content: {
      name: 'Round counter',
      enabled: false,
      content,
      info: '',
      button: { enabled: true, buttons: [] },
      data: {},
      export_with: { data: true, button: true },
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
        ...createDymodTestWorldbook(),
        id: 0,
        keys: ['雪'],
        comment: '雪境',
        content: '冰天雪地',
        extensions: {
          ...createDymodTestWorldbook().extensions,
          exclude_recursion: true,
          prevent_recursion: true,
          ...extensions,
        },
      },
    },
  };
}

describe('authoring entry rulesets', () => {
  it('applies character naming policy in the editor while retaining imported names', () => {
    const base = worldbookEntry();
    const character = {
      ...base,
      type: 'character' as const,
      content: { ...base.content, displayName: 'Old:Character' },
    };

    expect(runRulesetSync(editorEntryRuleset, character).summary.gate).toBe('blocked');
    expect(runRulesetSync(tavernJsonImportEntryRuleset, character).summary.gate).toBe('passed');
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
    entry.content.trimStrings = Array.from(
      { length: WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords + 1 },
      (_, index) => `trim-${index}`,
    );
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

  it.each([
    { exclude_recursion: true, prevent_recursion: true, path: null },
    { exclude_recursion: true, prevent_recursion: false, path: 'prevent_recursion' },
    { exclude_recursion: false, prevent_recursion: true, path: 'exclude_recursion' },
  ])('reports recursive activation as a non-blocking editor warning ($path)', ({ path, ...extensions }) => {
    const result = runRulesetSync(editorEntryRuleset, worldbookEntry(extensions));

    expect(result.summary).toMatchObject({ errorCount: 0, warningCount: path ? 1 : 0, gate: 'passed' });
    const findings = result.results.flatMap(rule => rule.findings);
    expect(findings).toEqual(path ? [expect.objectContaining({
      code: 'entry_recursion_activation_enabled',
      path: ['content', 'worldbook', 'extensions', path],
    })] : []);
  });

  it('does not warn about recursive activation in Regex entries or imported worldbooks', () => {
    expect(runRulesetSync(editorEntryRuleset, regexEntry()).summary.warningCount).toBe(0);
    expect(runRulesetSync(tavernJsonImportEntryRuleset, worldbookEntry({
      prevent_recursion: false,
    })).summary.warningCount).toBe(0);
  });

  it('warns about invalid script code in the editor and on import with located ranges', () => {
    const valid = scriptEntry('const rounds = await Promise.resolve(0);\nexport { rounds };');
    expect(runRulesetSync(editorEntryRuleset, valid).summary).toMatchObject({
      errorCount: 0, warningCount: 0, gate: 'passed',
    });

    const invalid = scriptEntry('// "import(x)" in a comment is fine\nconst x = import("./x.js");\nconst y = ;');
    const editor = runRulesetSync(editorEntryRuleset, invalid);
    const imported = runRulesetSync(tavernJsonImportEntryRuleset, invalid);
    expect(editor.summary).toMatchObject({ errorCount: 0, warningCount: 1, gate: 'passed' });
    expect(imported.summary).toMatchObject({ errorCount: 0, warningCount: 1, gate: 'passed' });
    const finding = editor.results.find((rule) => rule.ruleId === 'script.code')?.findings[0];
    expect(finding).toMatchObject({
      code: 'script_syntax_invalid',
      path: ['content', 'content'],
      textRange: { start: { line: 3, column: 11 } },
    });
    expect(imported.results.find((rule) => rule.ruleId === 'script.code')?.findings).toEqual([finding]);

    const dynamic = runRulesetSync(editorEntryRuleset, scriptEntry('const x = import("./x.js");'));
    expect(dynamic.results.flatMap((rule) => rule.findings)).toEqual([expect.objectContaining({
      code: 'script_dynamic_import_unsupported',
      textRange: { start: { line: 1, column: 11 }, end: { line: 1, column: 27 } },
    })]);
  });

  it.each([
    ['script_syntax_invalid', 'const broken = ;'],
    ['script_nesting_exceeded', `${'('.repeat(WORKSHOP_SCRIPT_CODE_MAX_NESTING + 1)}1${')'.repeat(WORKSHOP_SCRIPT_CODE_MAX_NESTING + 1)};`],
    ['script_inline_end_tag', 'const html = "</script>";'],
    ['script_static_import_unsupported', "import './helper.js';"],
    ['script_reexport_unsupported', "export * from './helper.js';"],
    ['script_dynamic_import_unsupported', "import('https://cdn.jsdelivr.net/gh/fanfan0309/daoyuan-baiyi-panel@main/index.js')"],
  ])('keeps %s non-blocking in the editor and on import', (code, content) => {
    for (const ruleset of [editorEntryRuleset, tavernJsonImportEntryRuleset]) {
      const result = runRulesetSync(ruleset, scriptEntry(content));

      expect(result.summary).toMatchObject({ errorCount: 0, warningCount: 1, gate: 'passed' });
      expect(result.results.flatMap((rule) => rule.findings)).toEqual([expect.objectContaining({ code })]);
    }
  });
});
