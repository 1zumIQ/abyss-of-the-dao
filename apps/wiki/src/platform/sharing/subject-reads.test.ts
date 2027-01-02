// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { wikiDatasetKeys, wikiEntryDocumentCodec } from '@daoyuan/content/wiki-dataset';
import { workshopWikiDatasetId } from '@daoyuan/content/wiki-dataset/identity';
import { datasetCharacterCodec } from '@daoyuan/data/artifacts';
import { createWikiDatasetReader } from '@daoyuan/data/dataset-reader';
import { createMemoryWikiDatasetStore, type MemoryWikiDatasetStore } from '@daoyuan/data/testing/wiki-dataset-store';
import { wikiEntryCardCodec } from '@daoyuan/sharing/og/wiki-subjects';
import { MOD_PACKAGE_ID, publishWorkshopDatasets, TEMPLATE_PACKAGE_ID, workshopCharacter, workshopEntryUuid, workshopImage } from '@/shared/testing/workshop-datasets';
import { wikiSubjectReads } from './subject-reads';

const harness = vi.hoisted(() => ({ store: null as MemoryWikiDatasetStore | null, browsing: true }));
vi.mock('cloudflare:workers', async (importOriginal) => {
  const { env } = await importOriginal<{ env: object }>();
  const flags = { getBooleanValue: async (key: string) => key === 'workshop-wiki-browsing' && harness.browsing };
  return { env: { ...env, WIKI_FLAGS: flags } };
});

const lin = workshopCharacter({
  index: 1, title: 'Lin', body: 'Lin guards the gate.',
  images: [workshopImage('portrait', 1), workshopImage('other', 2)], facets: { world: 'Lake', gender: 'female' },
});
const share = { kind: 'wiki-entry', entryKind: 'character', entryId: lin.id, message: 'Look here', createdAt: '2026-12-01T00:00:00.000Z' };
vi.mock('./share-store', () => ({ defaultShareStore: { get: async () => share } }));

describe('the subject a shared image shows', () => {
  it('answers a builtin character by any of its names', async () => {
    const envelope = await wikiSubjectReads.readCharacter('v51', '玉灵宫圣女');

    expect(datasetCharacterCodec.decode(envelope!).data.character.name).toBe('林若悠');
    await expect(wikiSubjectReads.readCharacter('v51', '不存在的角色')).resolves.toBeNull();
  });
});

describe('a Workshop entry off its own page', () => {
  beforeEach(async () => {
    vi.resetModules();
    harness.browsing = true;
    harness.store = createMemoryWikiDatasetStore();
    publishWorkshopDatasets(harness.store, [{ packageId: TEMPLATE_PACKAGE_ID, title: 'Template Characters', documents: [lin] }]);
    vi.doMock('#wiki/provider/wiki-datasets', () => ({ createWikiDatasetReadStore: () => harness.store }));
  });

  it('is read as its kind while the catalog lists it', async () => {
    const { wikiSubjectReads: reads } = await import('./subject-reads');

    expect(wikiEntryDocumentCodec.decode((await reads.readEntry('character', lin.id))!).data).toEqual(lin);
    await expect(reads.readEntry('lore', lin.id)).resolves.toBeNull();
    await expect(reads.readEntry('character', `workshop:${workshopEntryUuid(9)}`)).resolves.toBeNull();
  });

  it('sends only the card facts and first OG derivative when requested', async () => {
    const { wikiSubjectReads: reads } = await import('./subject-reads');
    const envelope = await reads.readEntry('character', lin.id, 'card');
    expect(envelope).toEqual(wikiEntryCardCodec.encode({
      kind: 'character', id: lin.id, title: lin.title, summary: lin.summary,
      facets: { world: 'Lake' }, images: [{ og: lin.images[0]!.og }],
    }));
  });

  it('shows a card even if another package it cites has an unreadable manifest', async () => {
    const store = harness.store!;
    const cited = workshopCharacter({ index: 2, title: 'Yun' });
    const datasetId = workshopWikiDatasetId(MOD_PACKAGE_ID);
    const citation = { kind: 'entry' as const, datasetId, entryKind: cited.kind, id: cited.id };
    publishWorkshopDatasets(store, [
      { packageId: TEMPLATE_PACKAGE_ID, title: 'Characters', documents: [{ ...lin, sources: [...lin.sources, citation] }] },
      { packageId: MOD_PACKAGE_ID, title: 'Cited', documents: [cited] },
    ]);
    const { datasets } = await createWikiDatasetReader({ store }).catalog();
    const key = wikiDatasetKeys.dataset(datasets.find((item) => item.datasetId === datasetId)!.manifest);
    store.values.delete(key);
    const { wikiSubjectReads: reads } = await import('./subject-reads');

    await expect(reads.readEntry('character', lin.id, 'card')).resolves.toMatchObject({ data: { title: lin.title } });
    expect(store.reads).not.toContain(key);
  });

  it('keeps existing links and images when sharing is off until browsing closes', async () => {
    const { wikiSubjectReads: reads } = await import('./subject-reads');
    const { resolveCachedShortShareLanding: resolve } = await import('./landing');
    await expect(resolve('entry12345')).resolves.toMatchObject({ kind: 'entry', entry: { document: { title: 'Lin' } } });

    harness.browsing = false;
    await expect(reads.readEntry('character', lin.id)).resolves.toBeNull();
    await expect(reads.readEntry('character', lin.id, 'card')).resolves.toBeNull();
    await expect(resolve('entry12346')).resolves.toEqual({ kind: 'invalid' });
  });
});
