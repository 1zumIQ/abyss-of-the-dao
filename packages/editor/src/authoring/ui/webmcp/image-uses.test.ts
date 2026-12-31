import { describe, expect, it } from 'vitest';

import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';
import type { ValidationLocatorV1 } from '@daoyuan/rules/findings';

import { DraftMutationCoordinator } from '../state/draft-mutation-coordinator';
import { draftEditor, draftTools } from './__fixtures__/draft-tools';

const { draft: { draftId, revision } } = draftEditor();
const uuid = (index: number) => `01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`;
const image = (index: number, path: string, file: string): WorkshopAuthoringAssetDescriptorV1 => {
  const assetId = `asset_${uuid(index)}`;
  return {
    assetId, label: path, path, source: 'draft_private', mimeType: 'image/webp', width: 8, height: 8, byteLength: 8,
    previewTarget: { kind: 'draft_asset', draftId, assetId, contentVersion: file.repeat(64) },
  };
};
const cover = image(1, WORKSHOP_DYMOD_COVER_ASSET_PATH, 'a');
const portrait = image(2, 'assets/portrait.webp', 'a');
const scene = image(3, 'assets/scene.webp', 'b');
const spare = image(4, 'assets/spare.webp', 'c');
const use: ValidationLocatorV1 = { area: 'entries', target: { kind: 'entry', entryId: `entry_${uuid(9)}` }, pointer: '/content/images/0/assetId' };

/** An agent on a draft whose cover and portrait hold the same file, and whose spare image nothing uses. */
function agentOnImages() {
  const server = { revision };
  const coordinator = new DraftMutationCoordinator({ draftId, revision });
  coordinator.register('readme', { revision, value: 'Saved' }, {
    load: async () => ({ revision, value: 'Saved' }),
    save: async (_value, current) => ({ revision: current, changed: false }),
  });
  const tool = draftTools({
    coordinator,
    api: {
      getAssets: async () => ({ draftId, revision, assets: [cover, portrait, scene, spare] }),
      getAssetReferences: async () => ({
        draftId, revision: server.revision, complete: true,
        references: { [cover.assetId]: [], [portrait.assetId]: [use], [scene.assetId]: [use] },
      }),
    },
  }).find(({ name }) => name === 'daoyuan.workshop.read_image_uses')!;
  return { server, coordinator, read: (input: object = {}) => tool.execute(input) };
}

describe('read_image_uses', () => {
  it('names the images that share a file and the unused ones, without where they are stored', async () => {
    await expect(agentOnImages().read()).resolves.toEqual({
      schemaVersion: 1,
      ok: true,
      data: {
        revision,
        unsavedSectionIds: [],
        complete: true,
        total: 3,
        images: [
          { assetId: cover.assetId, label: cover.label, path: cover.path, isCover: true, identicalAssetIds: [portrait.assetId], uses: [] },
          { assetId: portrait.assetId, label: portrait.label, path: portrait.path, isCover: false, identicalAssetIds: [cover.assetId], uses: [use] },
          { assetId: spare.assetId, label: spare.label, path: spare.path, isCover: false, identicalAssetIds: [], uses: [] },
        ],
        missingAssetIds: [],
      },
    });
  });

  it('answers for the requested images only', async () => {
    const missing = `asset_${uuid(5)}`;

    await expect(agentOnImages().read({ assetIds: [scene.assetId, missing] })).resolves.toMatchObject({
      data: { total: 1, images: [{ assetId: scene.assetId, identicalAssetIds: [], uses: [use] }], missingAssetIds: [missing] },
    });
  });

  it('says which sections hold edits that the answer does not cover', async () => {
    const { coordinator, read } = agentOnImages();
    coordinator.update('readme', '![](./assets/spare.webp)');

    await expect(read()).resolves.toMatchObject({ data: { unsavedSectionIds: ['readme'] } });
  });

  it('refuses uses of a revision that another tab saved', async () => {
    const { server, read } = agentOnImages();
    server.revision += 1;

    await expect(read()).resolves.toMatchObject({ ok: false, error: { code: 'DRAFT_RELOAD_REQUIRED' } });
  });
});
