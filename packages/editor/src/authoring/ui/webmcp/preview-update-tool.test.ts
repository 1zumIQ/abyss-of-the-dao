import { describe, expect, it } from 'vitest';

import type { WorkshopDraftUpdatePreview } from '@daoyuan/editor/authoring/domain';

import { DraftMutationCoordinator } from '../state/draft-mutation-coordinator';
import { draftEditor, draftTools } from './__fixtures__/draft-tools';

const { draft: { draftId, revision } } = draftEditor();
const id = (index: number) => `entry_01890d57-02d8-7cc1-98a1-${index.toString(16).padStart(12, '0')}`;
const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' };

/** An agent on a draft that turns 101 published entries off and replaces the built-in entry that one of them copies. */
function agentPreviewing() {
  const server = { revision };
  const preview: WorkshopDraftUpdatePreview = {
    draftId, revision, version: '1.1.0', baselineVersion: '1.0.0', additions: 101,
    enabled: { newInstall: 0, update: { publishedDefaults: 101, allOff: 0, unreadable: 0 } },
    entries: Array.from({ length: 101 }, (_, index) => ({
      entryId: id(index), type: 'worldbook', label: `Lore ${index}`, outcome: 'stays-on', publishedDefault: true, draftDefault: false,
    })),
    owners: [{ ownerId: 'daoyuan.core', version: '5.2.0' }],
    overlaps: [{
      entryId: id(0), label: 'Lore 0', replacementId: id(200), replacementLabel: 'Snow', target,
      fields: ['/content/worldbook/content'], sharedKeys: [],
    }],
    overlapsTruncated: false,
    unchecked: [],
  };
  const tool = draftTools({
    coordinator: new DraftMutationCoordinator({ draftId, revision }),
    api: { getUpdatePreview: async () => ({ ...preview, revision: server.revision }) },
  }).find(({ name }) => name === 'daoyuan.workshop.preview_update')!;
  return { server, tool, read: (input: object = {}) => tool.execute(input) as Promise<{ data: { entries: object[]; nextPage: object | null } }> };
}

describe('preview_update', () => {
  it('counts every row and returns the rest on the next page', async () => {
    const { read } = agentPreviewing();
    const first = await read();

    expect(first).toMatchObject({
      ok: true,
      data: {
        revision, baselineVersion: '1.0.0', enabled: { newInstall: 0, update: { publishedDefaults: 101 } },
        totals: { outcomes: { 'stays-on': 101, 'stays-off': 0, removed: 0, added: 0 }, overlaps: 1, unchecked: 0 },
        overlaps: [{ entryId: id(0), replacementId: id(200), target }],
        nextPage: { revision, offset: 100 },
      },
    });
    expect(first.data.entries).toHaveLength(100);
    await expect(read({ page: first.data.nextPage })).resolves.toMatchObject({
      data: { entries: [{ entryId: id(100) }], overlaps: [], nextPage: null },
    });
  });

  it('refuses a revision that another tab saved', async () => {
    const { server, read } = agentPreviewing();
    server.revision += 1;

    await expect(read()).resolves.toMatchObject({ ok: false, error: { code: 'DRAFT_RELOAD_REQUIRED' } });
  });
});
