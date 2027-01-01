import { describe, expect, it, vi } from 'vitest';

import { createDymodTestWorldbook } from '@daoyuan/domain/mod-content/testing/fixtures';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopAuthoringAssetReferencesSchema } from '@daoyuan/editor/authoring/domain';
import { createBlankAuthoringDraft } from '@daoyuan/editor/domain/blank-draft';
import { editDraftEntries } from '@daoyuan/editor/domain/entry-edits';
import { entryLocator, readmeLocator, styleLocator } from '@daoyuan/rules/submission/findings';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import * as Effect from 'effect/Effect';

import { workshopDraftAssetReferencesRead } from './asset-references';
import type { CurrentDraftSource } from './current-draft-source';

const mocks = vi.hoisted(() => ({ source: vi.fn() }));
vi.mock('./current-draft-source', async (importOriginal) => ({
  ...await importOriginal<typeof import('./current-draft-source')>(),
  readCurrentDraftSource: () => Effect.sync(mocks.source),
}));

const profileId = '01890d57-02d8-7cc1-98a1-123456789ab3';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const owner: WorkshopActor = { profileId, publisherId, status: 'active', roles: [] };
const uuid = (index: number) => `01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`;
const [snowEntry, frostEntry, scriptEntry, replacement] = [1, 2, 3, 4].map((index) => `entry_${uuid(index)}`) as [string, string, string, string];
const [cover, portrait, scene, spare] = [1, 2, 3, 4].map((index) => `asset_${uuid(index)}`) as [string, string, string, string];

const asset = (index: number, path: string, blob: string) => {
  const blobId = `sha256:${blob.repeat(64)}`;
  return { label: path, path, blobId, source: { kind: 'draft_private', privateObjectId: uuid(100 + index), blobId } };
};
const lore = (localId: number, images: readonly string[], content: string) => ({
  type: 'worldbook', operation: 'add',
  content: {
    displayName: `Lore ${localId}`, images: images.map((assetId) => ({ assetId, theme: 'default', tags: [] })),
    worldbook: { ...createDymodTestWorldbook(), id: localId, comment: `Lore ${localId}`, content },
  },
});
const resource = (index: number) => ({ kind: 'draft_private', privateObjectId: uuid(200 + index), blobId: `sha256:${'f'.repeat(64)}`, byteLength: 64 });
const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' };

/** The cover and the portrait hold the same file; nothing uses the spare image. */
function arrange() {
  const blank = createBlankAuthoringDraft('Weather');
  const source = {
    draftId: uuid(300), revision: 3, packageRecordId: uuid(301), packageId: `mod:${publisherId}.weather`,
    packageType: 'mod', ownerProfileId: profileId, baseReleaseId: null,
    draft: {
      ...blank,
      assets: {
        [cover]: asset(1, WORKSHOP_DYMOD_COVER_ASSET_PATH, 'a'), [portrait]: asset(2, 'assets/portrait.webp', 'a'),
        [scene]: asset(3, 'assets/scene.webp', 'b'), [spare]: asset(4, 'assets/spare.webp', 'c'),
      },
      entries: {
        [snowEntry]: lore(1, [scene, portrait], 'Snow'),
        [frostEntry]: lore(2, [scene], '![](./assets/portrait.webp) ![](./assets/portrait.webp)'),
        [scriptEntry]: { type: 'script', operation: 'add', name: 'Rounds', enabled: true, source: resource(1) },
        [replacement]: { type: 'worldbook', operation: 'replace', target, source: resource(2) },
      },
      readme: '![](./assets/portrait.webp)',
      styles: { 'assets/theme.css': '.hero { background: url("./scene.webp"); }' },
      ordering: { ...blank.ordering, worldbookOrder: [snowEntry, frostEntry], scriptOrder: [scriptEntry], styleOrder: ['assets/theme.css'] },
    },
  } as unknown as CurrentDraftSource;
  mocks.source.mockReset().mockImplementation(() => source);
  const readResource = vi.fn(async () => ({
    type: 'worldbook', operation: 'replace', target,
    patch: [
      { op: 'replace', path: '/content', value: 'New snow' },
      { op: 'add', path: '/images/-', value: { assetId: portrait, theme: 'default', tags: [] } },
    ],
  }));
  return {
    source,
    readResource,
    async read(actor = owner) {
      const open = await workshopDraftAssetReferencesRead.read(
        {} as WorkshopDatabaseTransaction, actor, { draftId: source.draftId }, () => ({ read: readResource as never }),
      );
      return open && workshopAuthoringAssetReferencesSchema.parse(await open());
    },
  };
}

describe('the image references of a draft', () => {
  it('places every use, and reads only the replacements that can add images', async () => {
    const { read, readResource } = arrange();

    await expect(read()).resolves.toEqual({
      draftId: uuid(300),
      revision: 3,
      complete: true,
      references: {
        [cover]: [],
        [portrait]: [
          entryLocator(snowEntry, '/content/images/1/assetId'),
          entryLocator(frostEntry, '/content/worldbook/content'),
          entryLocator(replacement, '/patch/1/value'),
          readmeLocator(),
        ],
        [scene]: [
          entryLocator(snowEntry, '/content/images/0/assetId'),
          entryLocator(frostEntry, '/content/images/0/assetId'),
          styleLocator('assets/theme.css'),
        ],
      },
    });
    expect(readResource).toHaveBeenCalledTimes(1);
  });

  it('moves one use to the cover through the pointer it reported, and keeps the others', async () => {
    const { source, read } = arrange();
    const before = (await read())!.references;
    const [use] = before[portrait]!;
    if (use?.area !== 'entries') throw new Error('Expected an entry use');

    const { draft, issues } = editDraftEntries(source.draft, {
      edits: [{ entryId: use.target.entryId, patch: [{ op: 'replace', path: use.pointer!, value: cover }] }], deletedEntryIds: [],
    }, { scriptAuthoringEnabled: true });
    mocks.source.mockReturnValue({ ...source, revision: 4, draft });

    expect(issues).toEqual([]);
    await expect(read()).resolves.toMatchObject({
      revision: 4, references: { ...before, [cover]: [use], [portrait]: before[portrait]!.slice(1) },
    });
  });

  it('is incomplete while a text names an image the draft does not have', async () => {
    const { source, read } = arrange();
    mocks.source.mockReturnValue({ ...source, draft: { ...source.draft, readme: '![](./assets/missing.webp)' } });

    await expect(read()).resolves.toMatchObject({ complete: false });
  });

  it('answers nothing to another author', async () => {
    const { read } = arrange();

    await expect(read({ ...owner, profileId: uuid(400) })).resolves.toBeNull();
  });
});
