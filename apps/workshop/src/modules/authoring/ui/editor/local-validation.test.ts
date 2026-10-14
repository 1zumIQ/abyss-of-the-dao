import { describe, expect, it } from 'vitest';

import type { DraftEntryV1 } from '@/modules/content/domain';

import { localEntryIssues } from './local-validation';

function worldbookEntry(
  extensionOverrides: Record<string, unknown> = {},
  contentOverrides: Record<string, unknown> = {},
): Extract<DraftEntryV1, { type: 'worldbook' }> {
  return {
    type: 'worldbook',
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
  } as Extract<DraftEntryV1, { type: 'worldbook' }>;
}

describe('localEntryIssues', () => {
  it.each(['扩展角色:雪', '角色详情：雪', '雪_夜'])('locates invalid character name %s despite transient draft fields', (displayName) => {
    const entry = worldbookEntry({}, { insertion_order: '' });
    const issues = localEntryIssues({
      type: 'character',
      content: { ...entry.content, displayName },
    });

    expect(issues).toEqual([{
      pointer: '/content/displayName',
      message: expect.stringContaining("colon"),
      code: 'character_name_contains_forbidden_character',
      severity: 'error',
    }]);
  });

  it.each([
    ['character', '艾琳·夜风'],
    ['worldbook', '角色详情:雪：补充'],
  ] as const)('accepts %s name %s', (type, displayName) => {
    const entry = worldbookEntry();
    expect(localEntryIssues({
      type,
      content: { ...entry.content, displayName },
    })).toEqual([]);
  });

  it('maps release-schema feedback to stable editor pointers and human copy', () => {
    const issues = localEntryIssues({
      type: 'regex',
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
      { pointer: '/content/scriptName', message: "The script name must not be empty or have leading or trailing spaces.", code: 'entry_content_schema_invalid', severity: 'error' },
      { pointer: '/content/findRegex', message: "The match expression must not be empty.", code: 'entry_content_schema_invalid', severity: 'error' },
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

    expect(issues).toEqual([
      { pointer: '/content/worldbook/extensions/probability', message: "The value is outside this field's valid range.", code: 'entry_content_schema_invalid', severity: 'error' },
    ]);
  });

  it('collapses equivalent schema issues into one field message', () => {
    const entry = worldbookEntry();
    entry.content.displayName = '';

    expect(localEntryIssues(entry)).toEqual([
      {
        pointer: '/content/displayName',
        message: "The entity name must not be empty or have leading or trailing spaces.",
        code: 'entry_content_schema_invalid',
        severity: 'error',
      },
    ]);
  });

  it('identifies invalid image comments without calling them entry names', () => {
    const entry = worldbookEntry();
    entry.content.images = [{
      assetId: 'asset_019f7920-0000-7000-8000-000000000003',
      theme: 'default',
      tags: [],
      comment: ' Night scene',
    }];

    expect(localEntryIssues(entry)).toEqual([
      {
        pointer: '/content/images/0/comment',
        message: "The image description must be valid text without leading or trailing spaces.",
        code: 'entry_content_schema_invalid',
        severity: 'error',
      },
    ]);
  });

  it('keeps incomplete image fields ahead of Tavern projection diagnostics', () => {
    const entry = worldbookEntry({}, {
      keys: Array.from({ length: 257 }, (_, index) => `key-${index}`),
    });
    entry.content.images = [{ assetId: null, theme: '', tags: [] }];

    const issues = localEntryIssues({
      type: 'character',
      content: { ...entry.content, displayName: '角色：雪' },
    });

    expect(issues).toContainEqual({
      pointer: '/content/displayName',
      message: expect.stringContaining("colon"),
      code: 'character_name_contains_forbidden_character',
      severity: 'error',
    });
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
      keys: Array.from({ length: 257 }, (_, index) => `key-${index}`),
    }))).toEqual([{
      pointer: '/content/worldbook/keys',
      message: 'Worldbook primary keywords are limited to 256 items and 4096 characters per item.',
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
    ))).toEqual([{
      pointer: '/content/worldbook/extensions/vectorized',
      message: 'Semantic matching and nonempty secondary-keyword filtering cannot both be represented by the current Tavern installation contract.',
      code: 'worldbook_vectorized_secondary_filter_incompatible',
      severity: 'error',
    }]);
  });

  it('reports non-blocking warning when an entry enables recursive activation', () => {
    const entry = worldbookEntry({ prevent_recursion: false });
    expect(localEntryIssues(entry)).toEqual([
      {
        pointer: '/content/worldbook/extensions/prevent_recursion',
        message: 'Recursive activation is enabled for this entry. Review and confirm it.',
        code: 'entry_recursion_activation_enabled',
        severity: 'warning',
      },
    ]);
  });
});
