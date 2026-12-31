import { describe, expect, it, vi } from 'vitest';

import * as Effect from 'effect/Effect';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  WORKSHOP_ENTRY_DETAILS_LIMITS,
  workshopAuthoringEntryDetailsSchema,
  workshopEntryDetailsRequestSchema,
  type WorkshopAuthoringEntryDetails,
} from '@daoyuan/editor/authoring/domain';

import { comparedDraft, entryId as id, entryIds as range, lore, otherAuthor, owner, type FixtureEntries } from './__fixtures__/compared-draft';
import { readDraftEntryDetails } from './entry-details';

const mocks = vi.hoisted(() => ({ source: vi.fn(), baseline: vi.fn() }));
vi.mock('./current-draft-source', async (importOriginal) => ({
  ...await importOriginal<typeof import('./current-draft-source')>(),
  readCurrentDraftSource: () => Effect.sync(mocks.source),
}));
vi.mock('@daoyuan/validation/server/release-baseline', () => ({
  readReleaseDiffBaseline: () => Effect.sync(mocks.baseline),
}));

const body = '/content/worldbook/content';

const regex = (name: string) => ({
  type: 'regex', operation: 'add', name, enabled: true, localId: '01890d57-02d8-4cc1-98a1-123456789abc',
  source: { kind: 'draft_private', privateObjectId: '01890d57-02d8-7cc1-98a1-123456789aff', blobId: `sha256:${'b'.repeat(64)}`, byteLength: 64 },
});
const replacement = {
  type: 'worldbook', operation: 'replace', target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' },
  source: { kind: 'draft_private', privateObjectId: '01890d57-02d8-7cc1-98a1-123456789afe', blobId: `sha256:${'c'.repeat(64)}`, byteLength: 64 },
};
const edits = (value: string) => [{ op: 'replace', path: body.slice('/content'.length), value }];
const regexTarget = { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.status' };
/** A replacement whose stored object is addressed by the text its edits write. */
const regexReplacement = (value: string) => ({
  ...replacement, type: 'regex', target: regexTarget, source: { ...replacement.source, blobId: `sha256:${Buffer.from(value).toString('hex').padEnd(64, '0')}` },
});

function arrange(saved: FixtureEntries, published: FixtureEntries | null) {
  const { source, baseline } = comparedDraft(saved, published);
  mocks.source.mockReset().mockReturnValue(source);
  mocks.baseline.mockReset().mockImplementation(baseline);
  const readPatch = vi.fn(async ({ blobId }: { blobId: string }) => (blobId === replacement.source.blobId
    ? { type: 'worldbook', patch: edits('New snow') }
    : { type: 'regex', patch: edits(Buffer.from(blobId.slice('sha256:'.length), 'hex').toString().replaceAll('\0', '')) }));
  return {
    readPatch,
    async read(request: object = {}, actor = owner): Promise<WorkshopAuthoringEntryDetails | null> {
      const open = await readDraftEntryDetails(
        {} as WorkshopDatabaseTransaction, actor, source.draftId, workshopEntryDetailsRequestSchema.parse(request),
        () => ({ read: readPatch as never }),
      );
      return open && workshopAuthoringEntryDetailsSchema.parse(await open());
    },
  };
}

describe('a draft of 451 entries with more than 256 changes', () => {
  // 300 rewritten, 131 kept, 20 added and 10 removed.
  const rewritten = range(0, 300);
  const added = range(431, 451);
  const removed = range(451, 461);
  const kept = Object.fromEntries(range(300, 431).map((entryId, index) => [entryId, lore(300 + index, 'Kept')]));
  const draft = {
    ...Object.fromEntries(rewritten.map((entryId, index) => [entryId, lore(index, `Rewritten ${'雪'.repeat(300)}`)])),
    ...kept,
    ...Object.fromEntries(added.map((entryId, index) => [entryId, lore(431 + index, 'Added')])),
  };
  const release = {
    ...Object.fromEntries(rewritten.map((entryId, index) => [entryId, lore(index, 'Published')])),
    ...kept,
    ...Object.fromEntries(removed.map((entryId, index) => [entryId, lore(451 + index, 'Removed')])),
  };

  it.each([
    ['summaries', []],
    ['bodies', [body]],
  ])('returns the %s of every change exactly once', async (_kind, fields) => {
    const { read } = arrange(draft, release);
    const pages = [(await read({ fields }))!];
    while (pages.at(-1)!.nextOffset !== null) pages.push((await read({ fields, offset: pages.at(-1)!.nextOffset }))!);

    expect(pages.flatMap(({ entries }) => entries.map(({ entryId }) => entryId))).toEqual([...rewritten, ...added, ...removed]);
    for (const page of pages) {
      expect(page).toMatchObject({ revision: 3, baselineVersion: '1.0.0', total: 330 });
      expect(Buffer.byteLength(JSON.stringify(page.entries))).toBeLessThan(WORKSHOP_ENTRY_DETAILS_LIMITS.pageBytes * 1.01);
    }
    expect(mocks.source).toHaveBeenCalledTimes(pages.length);
  });

  it('reads named entries with both values of a field that differs', async () => {
    const { read } = arrange(draft, release);
    const missing = id(9_999);
    const [first, unchanged, gone] = [rewritten[0]!, id(300), removed[0]!];

    const result = (await read({ entryIds: [first, unchanged, gone, missing], fields: [body, '/content/displayName', '/content/none'] }))!;

    expect(result).toMatchObject({ total: 3, nextOffset: null, missingEntryIds: [missing] });
    expect(result.entries).toEqual([
      expect.objectContaining({
        entryId: first, label: 'Lore 0', change: expect.objectContaining({ kind: 'changed', fieldChangeCount: 1 }),
        saved: { [body]: expect.stringContaining('Rewritten'), '/content/displayName': 'Lore 0' }, published: { [body]: 'Published' },
      }),
      {
        entryId: unchanged, type: 'worldbook', operation: 'add', label: 'Lore 300', change: null,
        saved: { [body]: 'Kept', '/content/displayName': 'Lore 300' },
      },
      {
        entryId: gone, type: 'worldbook', operation: 'add', label: null, change: expect.objectContaining({ kind: 'removed' }),
        published: { [body]: 'Removed', '/content/displayName': 'Lore 451' },
      },
    ]);
  });
});

describe('entry details', () => {
  it('compares a first release with nothing', async () => {
    await expect(arrange({ [id(1)]: lore(1, 'New') }, null).read()).resolves.toMatchObject({
      baselineVersion: null, entries: [{ entryId: id(1), change: { kind: 'added' } }],
    });
  });

  it('shows the name and switch of a Regex entry and names no stored object', async () => {
    const details = await arrange({ [id(1)]: regex('Clock') }, { [id(1)]: regex('Status') }).read({ fields: ['', '/content/name'] });

    expect(details).toMatchObject({ entries: [{ saved: { '/content/name': 'Clock' }, published: { '/content/name': 'Status' } }] });
    expect(JSON.stringify(details)).not.toContain('privateObjectId');
  });

  it('opens the edits of a replacement only when a field asks for them', async () => {
    const { read, readPatch } = arrange({ [id(1)]: replacement }, null);

    await expect(read({ fields: ['/content/target'] })).resolves.toMatchObject({ entries: [{ saved: { '/content/target': replacement.target } }] });
    expect(readPatch).not.toHaveBeenCalled();
    await expect(read({ fields: ['/content/patch'] })).resolves.toMatchObject({ entries: [{ saved: { '/content/patch': edits('New snow') } }] });
    expect(readPatch).toHaveBeenCalledExactlyOnceWith(replacement.source);
  });

  it('shows the published edits of a replacement that was changed or removed', async () => {
    const [changed, removed, kept] = [id(1), id(2), id(3)];
    const { read, readPatch } = arrange(
      { [changed]: regexReplacement('New'), [kept]: regexReplacement('Kept') },
      { [changed]: regexReplacement('Old'), [removed]: regexReplacement('Gone'), [kept]: regexReplacement('Kept') },
    );

    const { entries } = (await read({ entryIds: [changed, removed, kept], fields: ['/content/patch', '/content/target'] }))!;

    const target = { '/content/target': regexTarget };
    expect(entries.map(({ saved, published }) => ({ saved, published }))).toEqual([
      { saved: { '/content/patch': edits('New'), ...target }, published: { '/content/patch': edits('Old') } },
      { saved: undefined, published: { '/content/patch': edits('Gone'), ...target } },
      { saved: { '/content/patch': edits('Kept'), ...target }, published: undefined },
    ]);
    expect(readPatch).toHaveBeenCalledTimes(4);
  });

  it('returns an entry larger than a page alone', async () => {
    const { read } = arrange({ [id(1)]: lore(1, 'x'.repeat(WORKSHOP_ENTRY_DETAILS_LIMITS.pageBytes)), [id(2)]: lore(2, 'Short') }, null);

    await expect(read({ fields: [body] })).resolves.toMatchObject({ entries: [{ entryId: id(1) }], nextOffset: 1 });
    await expect(read({ fields: [body], offset: 1 })).resolves.toMatchObject({ entries: [{ entryId: id(2) }], nextOffset: null });
  });

  it('is hidden from other authors', async () => {
    await expect(arrange({ [id(1)]: lore(1, 'New') }, null).read({}, otherAuthor))
      .resolves.toBeNull();
  });
});
