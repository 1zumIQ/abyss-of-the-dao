import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { describe, expect, it } from 'vitest';

import type { WorkshopDraftAddedEntry } from '@daoyuan/domain/entry-content';

import { localEntryIssues } from './local-validation';
import { messages } from './messages';

function worldbookEntry(
  extensionOverrides: Record<string, unknown> = {},
  contentOverrides: Record<string, unknown> = {},
): Extract<WorkshopDraftAddedEntry, { type: 'worldbook' }> {
  const worldbook = createDymodTestWorldbook();
  return {
    type: 'worldbook',
    operation: 'add',
    content: {
      displayName: '条目',
      images: [],
      worldbook: {
        ...worldbook, id: 0, comment: 'Entries', content: '内容',
        extensions: { ...worldbook.extensions, exclude_recursion: true, prevent_recursion: true, ...extensionOverrides },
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

  it('updates the message when the reader changes language without editing the entry', () => {
    const entry = worldbookEntry();
    entry.content.displayName = '';
    const key = 'humanentryissue.theEntityNameMustNotBeEmptyOrHave';
    expect(localEntryIssues(entry, 'en')[0]?.message).toBe(messages.en[key]);
    expect(localEntryIssues(entry, 'zh')[0]?.message).toBe(messages.zh[key]);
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
      keys: Array.from({ length: WORKSHOP_CONTENT_LIMITS.keywords + 1 }, (_, index) => `key-${index}`),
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
      keys: Array.from({ length: WORKSHOP_CONTENT_LIMITS.keywords + 1 }, (_, index) => `key-${index}`),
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
});
