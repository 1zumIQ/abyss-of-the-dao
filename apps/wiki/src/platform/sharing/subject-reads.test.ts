// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { wikiEntryDocumentCodec } from '@daoyuan/content/wiki-dataset';
import { datasetCharacterCodec } from '@daoyuan/data/artifacts';
import { createMemoryWikiDatasetStore, type MemoryWikiDatasetStore } from '@daoyuan/data/testing/wiki-dataset-store';
import { publishWorkshopDatasets, TEMPLATE_PACKAGE_ID, workshopCharacter, workshopEntryUuid } from '@/shared/testing/workshop-datasets';
import { wikiSubjectReads } from './subject-reads';

const harness = vi.hoisted(() => ({ store: null as MemoryWikiDatasetStore | null, browsing: true }));
vi.mock('cloudflare:workers', async (importOriginal) => {
  const { env } = await importOriginal<{ env: object }>();
  return { env: { ...env, WIKI_FLAGS: { getBooleanValue: async () => harness.browsing } } };
});

const lin = workshopCharacter({ index: 1, title: 'Lin', body: 'Lin guards the gate.' });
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

  it('shows neither its image nor its shares while Workshop browsing is off', async () => {
    const { wikiSubjectReads: reads } = await import('./subject-reads');
    const { resolveCachedShortShareLanding: resolve } = await import('./landing');
    await expect(resolve('entry12345')).resolves.toMatchObject({ kind: 'entry', entry: { document: { title: 'Lin' } } });

    harness.browsing = false;
    await expect(reads.readEntry('character', lin.id)).resolves.toBeNull();
    await expect(resolve('entry12346')).resolves.toEqual({ kind: 'invalid' });
  });
});
