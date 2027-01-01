import { describe, expect, it } from 'vitest';

import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import type { ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';

import { createBlankAuthoringDraft } from './blank-draft';
import { editDraftEntries, editDraftEntriesBodySchema, WORKSHOP_ENTRY_EDITS_MAX, type DraftEntryEdits } from './entry-edits';

const id = (index: number) => `entry_01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`;
const [snow, rain, regex, script, replacement, missing] = [1, 2, 3, 4, 5, 6].map(id) as [string, string, string, string, string, string];
const source = {
  kind: 'draft_private', privateObjectId: '01890d57-02d8-7cc1-98a1-123456789aff', blobId: `sha256:${'b'.repeat(64)}`, byteLength: 64,
} as const;

const worldbook = (localId: number, comment: string) => ({
  type: 'worldbook', operation: 'add',
  content: { displayName: comment, images: [], worldbook: { ...createDymodTestWorldbook(), id: localId, comment } },
} as const);

const draft: ReadonlyAuthoringDraftData = {
  ...createBlankAuthoringDraft('Weather'),
  entries: {
    [snow]: worldbook(1, 'Snow'),
    [rain]: worldbook(2, 'Rain'),
    [regex]: { type: 'regex', operation: 'add', name: 'Status', enabled: true, localId: '01890d57-02d8-4cc1-98a1-123456789abc', source },
    [script]: { type: 'script', operation: 'add', name: 'Clock', enabled: true, localId: '01890d57-02d8-4cc1-98a1-123456789abd', source },
    [replacement]: { type: 'worldbook', operation: 'replace', target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' }, patch: [] },
  } as ReadonlyAuthoringDraftData['entries'],
  ordering: {
    ...createBlankAuthoringDraft('Weather').ordering, worldbookOrder: [snow, rain], regexOrder: [regex], scriptOrder: [script],
  },
};

const replace = (entryId: string, path: string, value: string | boolean | number) => ({ entryId, patch: [{ op: 'replace' as const, path, value }] });
const edit = (edits: DraftEntryEdits['edits'], deletedEntryIds: readonly string[] = [], scriptAuthoringEnabled = true) => (
  editDraftEntries(draft, { edits, deletedEntryIds }, { scriptAuthoringEnabled })
);

describe('editing several Draft entries together', () => {
  it('changes and deletes the named entries and leaves the rest', () => {
    const { draft: next, issues } = edit([
      replace(snow, '/content/worldbook/content', 'Snow falls.'),
      replace(regex, '/content/enabled', false),
      replace(script, '/content/name', 'Calendar'),
    ], [rain]);

    expect(issues).toEqual([]);
    expect(next.entries).toMatchObject({
      [snow]: { content: { worldbook: { content: 'Snow falls.', comment: 'Snow' } } },
      [regex]: { enabled: false, name: 'Status' },
      [script]: { name: 'Calendar', enabled: true },
    });
    expect(next.entries).not.toHaveProperty(rain);
    expect(next.entries[replacement]).toBe(draft.entries[replacement]);
    expect(next.ordering).toMatchObject({ worldbookOrder: [snow], regexOrder: [regex], scriptOrder: [script] });
  });

  it.each([
    ['a missing entry', replace(missing, '/enabled', true), { code: 'ENTRY_NOT_FOUND' }],
    ['a replacement', replace(replacement, '/patch', 'x'), { code: 'ENTRY_CONVERSION_INVALID' }],
    ['a platform identity', replace(snow, '/content/worldbook/id', 9), { code: 'ENTRY_IDENTITY_CHANGED' }],
    ['an entry type', replace(snow, '/type', 'character'), { code: 'ENTRY_CONTENT_INVALID', pointer: '/type' }],
    ['a value of the wrong kind', replace(snow, '/content/worldbook/content', 5), { code: 'ENTRY_CONTENT_INVALID', pointer: '/content/worldbook/content' }],
    ['uploaded content', replace(regex, '/content/resource', 'x'), { code: 'ENTRY_PATCH_FAILED', pointer: '/content/resource' }],
    ['a value that is not there', replace(snow, '/content/worldbook/none', 'x'), { code: 'ENTRY_PATCH_FAILED', pointer: '/content/worldbook/none' }],
  ])('refuses to change %s', (_target, refused, issue) => {
    const { draft: next, issues } = edit([replace(rain, '/content/worldbook/content', 'Rain falls.'), refused]);

    expect(issues).toEqual([expect.objectContaining({ entryId: refused.entryId, ...issue })]);
    expect(next).toBe(draft);
  });

  it('refuses scripts while script authoring is off and still changes Regex entries', () => {
    expect(edit([replace(script, '/content/enabled', false)], [], false).issues)
      .toEqual([expect.objectContaining({ entryId: script, code: 'SCRIPT_AUTHORING_UNAVAILABLE' })]);
    expect(edit([replace(regex, '/content/enabled', false)], [], false).issues).toEqual([]);
  });

  it('names every entry that cannot change', () => {
    expect(edit([replace(snow, '/content/worldbook/content', 5), replace(missing, '/enabled', true)], [id(7)]).issues.map(({ entryId }) => entryId))
      .toEqual([snow, missing, id(7)]);
  });

  it('makes a change depend on the value it was written for', () => {
    const stale = { op: 'test' as const, path: '/content/worldbook/content', value: 'What another tab replaced' };
    const change = replace(snow, '/content/worldbook/content', 'Snow falls.');

    expect(edit([{ ...change, patch: [stale, ...change.patch] }]).issues).toEqual([expect.objectContaining({ code: 'ENTRY_PATCH_FAILED' })]);
  });
});

describe('the entry edits command', () => {
  const parse = (edits: DraftEntryEdits['edits'], deletedEntryIds: readonly string[]) => editDraftEntriesBodySchema.safeParse({
    schemaVersion: 3, data: { expectedRevision: 3, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, edits, deletedEntryIds },
  }).success;

  it.each([
    ['nothing', [], [], false],
    ['one entry twice', [replace(snow, '/content/displayName', 'A'), replace(snow, '/content/displayName', 'B')], [], false],
    ['an entry it also deletes', [replace(snow, '/content/displayName', 'A')], [snow], false],
    ['the most entries', [], Array.from({ length: WORKSHOP_ENTRY_EDITS_MAX }, (_, index) => id(index)), true],
    ['too many entries', [replace(snow, '/content/displayName', 'A')], Array.from({ length: WORKSHOP_ENTRY_EDITS_MAX }, (_, index) => id(index + 2)), false],
  ] as const)('names %s', (_case, edits, deletedEntryIds, accepted) => {
    expect(parse(edits, deletedEntryIds)).toBe(accepted);
  });
});
