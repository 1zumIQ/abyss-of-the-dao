import { WORKSHOP_TAVERN_PROTOCOL_LIMITS } from '@daoyuan/domain/tavern';
import { describe, expect, it } from 'vitest';

import type { WorkshopDraftAddedEntry } from '@daoyuan/domain/entry-content';

import { localEntryIssues } from './local-validation';

function worldbookEntry(
  extensionOverrides: Record<string, unknown> = {},
  contentOverrides: Record<string, unknown> = {},
): Extract<WorkshopDraftAddedEntry, { type: 'worldbook' }> {
  return {
    type: 'worldbook',
    operation: 'add',
    content: {
      displayName: '条目',
      images: [],
      worldbook: {
        id: 0,
        keys: [],
        secondary_keys: [],
        comment: "Entries",
        content: '内容',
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
        ...extensionOverrides,
        },
        ...contentOverrides,
      },
    },
  } as Extract<WorkshopDraftAddedEntry, { type: 'worldbook' }>;
}

describe('localEntryIssues', () => {
  it('locates an invalid character name despite transient numeric draft fields', () => {
    const displayName = '雪_夜';
    const entry = worldbookEntry({}, { insertion_order: '', keys: [displayName] });
    const issues = localEntryIssues({
      type: 'character',
      operation: 'add',
      content: { ...entry.content, displayName },
    });

    expect(issues).toMatchObject([{
      pointer: '/content/displayName',
      code: 'character_name_contains_forbidden_character',
      severity: 'error',
    }]);
  });

  it.each([
    ['character', '艾琳·夜风'],
    ['worldbook', '角色详情:雪：补充'],
  ] as const)('accepts %s name %s', (type, displayName) => {
    const entry = worldbookEntry({}, { keys: [displayName] });
    expect(localEntryIssues({
      type,
      operation: 'add',
      content: { ...entry.content, displayName },
    })).toEqual([]);
  });

  it('maps release-schema feedback to stable editor pointers', () => {
    const issues = localEntryIssues({
      type: 'regex',
      operation: 'add',
      content: {
        id: '550e8400-e29b-41d4-a716-446655440000',
        scriptName: '',
        disabled: false,
        runOnEdit: false,
        findRegex: '',
        trimStrings: [],
        replaceString: '',
        placement: [],
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
        markdownOnly: false,
        promptOnly: false,
      },
    });

    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ pointer: '/content/scriptName', code: 'entry_content_schema_invalid', severity: 'error' }),
      expect.objectContaining({ pointer: '/content/findRegex', code: 'entry_content_schema_invalid', severity: 'error' }),
    ]));
  });

  it('ignores transient string states in draft-tolerant numeric fields', () => {
    const issues = localEntryIssues(worldbookEntry(
      { scan_depth: '', sticky: '3', delay_until_recursion: '2' },
      { insertion_order: '12' },
    ));

    expect(issues).toEqual([]);
  });

  it('still reports genuine range feedback on numeric fields', () => {
    const issues = localEntryIssues(worldbookEntry({ probability: 500 }));

    expect(issues).toMatchObject([
      { pointer: '/content/worldbook/extensions/probability', code: 'entry_content_schema_invalid', severity: 'error' },
    ]);
  });

  it('collapses equivalent schema issues into one field message', () => {
    const entry = worldbookEntry();
    entry.content.displayName = '';

    expect(localEntryIssues(entry)).toMatchObject([
      {
        pointer: '/content/displayName',
        code: 'entry_content_schema_invalid',
        severity: 'error',
      },
    ]);
  });

  it('locates invalid image comments separately from entry names', () => {
    const entry = worldbookEntry();
    entry.content.images = [{
      assetId: 'asset_019f7920-0000-7000-8000-000000000003',
      theme: 'default',
      tags: [],
      comment: ' Night scene',
    }];

    expect(localEntryIssues(entry)).toMatchObject([
      {
        pointer: '/content/images/0/comment',
        code: 'entry_content_schema_invalid',
        severity: 'error',
      },
    ]);
  });

  it('keeps incomplete image fields ahead of Tavern projection diagnostics', () => {
    const entry = worldbookEntry({}, {
      keys: Array.from({ length: WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords + 1 }, (_, index) => `key-${index}`),
    });
    entry.content.images = [{ assetId: null, theme: '', tags: [] }];

    const issues = localEntryIssues({
      type: 'character',
      operation: 'add',
      content: { ...entry.content, displayName: '角色：雪' },
    });

    expect(issues).toContainEqual(expect.objectContaining({
      pointer: '/content/displayName',
      code: 'character_name_contains_forbidden_character',
      severity: 'error',
    }));
    expect(issues).toContainEqual(expect.objectContaining({
      pointer: '/content/images/0/assetId',
      severity: 'error',
    }));
    expect(issues).not.toContainEqual(expect.objectContaining({
      pointer: '/content/worldbook/keys',
    }));
  });

  it('accepts supported hidden behavior and locates target bounds', () => {
    expect(localEntryIssues(worldbookEntry({
      group: 'weighted-group',
      group_override: true,
      group_weight: 250,
      use_group_scoring: true,
      match_whole_words: true,
      match_scenario: true,
    }))).toEqual([]);

    expect(localEntryIssues(worldbookEntry({}, {
      keys: Array.from({ length: WORKSHOP_TAVERN_PROTOCOL_LIMITS.keywords + 1 }, (_, index) => `key-${index}`),
    }))).toMatchObject([{
      pointer: '/content/worldbook/keys',
      code: 'worldbook_primary_keywords_out_of_range',
      severity: 'error',
    }]);

    expect(localEntryIssues(worldbookEntry(
      { vectorized: true },
      {
        keys: ['primary'],
        secondary_keys: ['required filter'],
        selective: true,
      },
    ))).toMatchObject([{
      pointer: '/content/worldbook/extensions/vectorized',
      code: 'worldbook_vectorized_secondary_filter_incompatible',
      severity: 'error',
    }]);
  });

  it('reports non-blocking warning when an entry enables recursive activation', () => {
    const entry = worldbookEntry({ prevent_recursion: false });
    const issue = localEntryIssues(entry)[0];
    expect(issue).toMatchObject({
      pointer: '/content/worldbook/extensions/prevent_recursion',
      code: 'entry_recursion_activation_enabled',
      severity: 'warning',
    });
    expect(issue?.message).toMatch(/disable recursive activation/iu);
    expect(issue?.message).not.toMatch(/not supported/iu);
  });

  it.each([
    ['en', /frozen.*@main.*change after review/u],
    ['zh', /不随提交冻结.*@main.*审核后变化/u],
  ] as const)('keeps the mutable remote import risk visible as a localized %s warning', (locale, risk) => {
    const entry: WorkshopDraftAddedEntry = {
      type: 'script',
      operation: 'add',
      content: {
        name: 'Remote panel', enabled: true,
        content: "import('https://cdn.jsdelivr.net/gh/fanfan0309/daoyuan-baiyi-panel@main/index.js')",
        info: '', button: { enabled: true, buttons: [] }, data: {},
        export_with: { data: true, button: true },
      },
    };

    expect(localEntryIssues(entry, locale)).toEqual([expect.objectContaining({
      code: 'script_dynamic_import_unsupported',
      severity: 'warning',
      pointer: '/content/content',
      textPosition: { line: 1, column: 1 },
      message: expect.stringMatching(risk),
    })]);
    expect(localEntryIssues(entry, locale)[0]?.message).toMatch(
      locale === 'zh' ? /第 1 行第 1 列/u : /Line 1, column 1/u,
    );
  });
});
