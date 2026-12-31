import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';

import { runRulesetSync } from '@daoyuan/rule-engine/engine';
import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_SCRIPT_CODE_MAX_NESTING,
  patchedEntryAsAddition,
  scriptCodeRule,
  tavernJsonImportEntryRuleset,
} from './index';
import { editorEntryRuleset } from './editor';
import type { WorkshopDraftAddedEntry } from '@daoyuan/domain/entry-content';

type DraftEntryV1 = WorkshopDraftAddedEntry;

function regexEntry(): Extract<DraftEntryV1, { type: 'regex' }> {
  return {
    type: 'regex',
    operation: 'add',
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

function scriptEntry(content: string): Extract<WorkshopDraftAddedEntry, { type: 'script' }> {
  return {
    type: 'script',
    operation: 'add',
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
    operation: 'add',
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

function characterEntry(): Extract<WorkshopDraftAddedEntry, { type: 'character' }> {
  const entry = worldbookEntry();
  return { ...entry, type: 'character' };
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

  it.each([{ keys: [] }, { keys: ['', '  '] }])('rejects ineffective primary keywords $keys despite secondary conditions', ({ keys }) => {
    const character = characterEntry();
    character.content.worldbook.keys = keys;
    character.content.worldbook.secondary_keys = ['secondary AND'];
    character.content.worldbook.selective = true;
    character.content.worldbook.extensions.selectiveLogic = 3;

    const result = runRulesetSync(editorEntryRuleset, character);
    expect(result.summary.gate).toBe('blocked');
    expect(result.results.flatMap((rule) => rule.findings)).toMatchObject([{
      code: 'character_keyword_trigger_requires_primary_keyword',
      path: ['content', 'worldbook', 'keys'],
    }]);
  });

  it('rejects a blank enabled Character body despite valid primary keywords', () => {
    const character = characterEntry();
    character.content.worldbook.content = '  \n ';

    const result = runRulesetSync(editorEntryRuleset, character);
    expect(result.summary.gate).toBe('blocked');
    expect(result.results.flatMap((rule) => rule.findings)).toMatchObject([{
      code: 'character_body_required',
      path: ['content', 'worldbook', 'content'],
    }]);
  });

  it('allows disabled, constant, vectorized and conditionally triggered Characters', () => {
    const alwaysActive = characterEntry();
    alwaysActive.content.worldbook.constant = true;
    alwaysActive.content.worldbook.keys = [];
    expect(runRulesetSync(editorEntryRuleset, alwaysActive).summary.gate).toBe('passed');

    const disabledEmpty = characterEntry();
    disabledEmpty.content.worldbook.enabled = false;
    disabledEmpty.content.worldbook.keys = [];
    disabledEmpty.content.worldbook.content = '  ';
    expect(runRulesetSync(editorEntryRuleset, disabledEmpty).summary.gate).toBe('passed');

    const vectorized = characterEntry();
    vectorized.content.worldbook.keys = [];
    vectorized.content.worldbook.extensions.vectorized = true;
    expect(runRulesetSync(editorEntryRuleset, vectorized).summary.gate).toBe('passed');

    const andWithPrimary = characterEntry();
    andWithPrimary.content.worldbook.keys = ['primary'];
    andWithPrimary.content.worldbook.secondary_keys = ['secondary'];
    andWithPrimary.content.worldbook.selective = true;
    andWithPrimary.content.worldbook.extensions.selectiveLogic = 3;
    expect(runRulesetSync(editorEntryRuleset, andWithPrimary).summary.gate).toBe('passed');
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
      { length: WORKSHOP_CONTENT_LIMITS.keywords + 1 },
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

  it.each([worldbookEntry(), characterEntry(), regexEntry()])('finds no script code in a $type, so the editor leaves the rule out', async (entry) => {
    expect(await scriptCodeRule.evaluate(entry)).toEqual([]);
  });

  it('keeps syntax and module warnings located on import', () => {
    const valid = scriptEntry('const rounds = await Promise.resolve(0);\nexport { rounds };');
    expect(runRulesetSync(tavernJsonImportEntryRuleset, valid).summary).toMatchObject({
      errorCount: 0, warningCount: 0, gate: 'passed',
    });

    const invalid = scriptEntry('// "import(x)" in a comment is fine\nconst x = import("./x.js");\nconst y = ;');
    const syntax = runRulesetSync(tavernJsonImportEntryRuleset, invalid);
    expect(syntax.summary).toMatchObject({ errorCount: 0, warningCount: 1, gate: 'passed' });
    expect(syntax.results.flatMap((rule) => rule.findings)).toEqual([expect.objectContaining({
      code: 'script_syntax_invalid',
      path: ['content', 'content'],
      textRange: { start: { line: 3, column: 11 }, end: { line: 3, column: 12 } },
    })]);

    const dynamic = runRulesetSync(tavernJsonImportEntryRuleset, scriptEntry('const x = import("./x.js");'));
    expect(dynamic.summary).toMatchObject({ errorCount: 0, warningCount: 1, gate: 'passed' });
    expect(dynamic.results.flatMap((rule) => rule.findings)).toEqual([expect.objectContaining({
      code: 'script_dynamic_import_unsupported',
      path: ['content', 'content'],
      textRange: { start: { line: 1, column: 11 }, end: { line: 1, column: 27 } },
    })]);
  });

  it.each([
    ['script_nesting_exceeded', `${'('.repeat(WORKSHOP_SCRIPT_CODE_MAX_NESTING + 1)}1${')'.repeat(WORKSHOP_SCRIPT_CODE_MAX_NESTING + 1)};`],
    ['script_inline_end_tag', 'const html = "</script>";'],
    ['script_static_import_unsupported', "import './helper.js';"],
    ['script_reexport_unsupported', "export * from './helper.js';"],
  ])('keeps %s non-blocking on import', (code, content) => {
    const result = runRulesetSync(tavernJsonImportEntryRuleset, scriptEntry(content));

    expect(result.summary).toMatchObject({ errorCount: 0, warningCount: 1, gate: 'passed' });
    expect(result.results.flatMap((rule) => rule.findings)).toEqual([expect.objectContaining({ code })]);
  });

  it('judges a patched result as the addition it produces, whatever images it keeps', () => {
    const published = {
      ...characterEntry().content,
      images: [{ url: 'https://images.example.test/a.webp', theme: 'Winter', tags: [] }],
    };
    published.worldbook = { ...published.worldbook, content: ' ' };
    const result = runRulesetSync(editorEntryRuleset, patchedEntryAsAddition('character', published));
    expect(result.results.flatMap((rule) => rule.findings)).toMatchObject([{
      code: 'character_body_required',
      path: ['content', 'worldbook', 'content'],
    }]);
    expect(patchedEntryAsAddition('regex', regexEntry().content)).toEqual(regexEntry());
  });
});
