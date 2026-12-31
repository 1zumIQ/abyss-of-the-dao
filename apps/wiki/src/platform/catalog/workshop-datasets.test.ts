// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
import { workshopWikiDatasetId } from '@daoyuan/content/wiki-dataset/identity';
import { createWikiDatasetReader, WikiDatasetUnavailableError } from '@daoyuan/data/dataset-reader';
import { createMemoryWikiDatasetStore, type MemoryWikiDatasetStore } from '@daoyuan/data/testing/wiki-dataset-store';
import {
  MOD_PACKAGE_ID,
  publishWorkshopDatasets,
  TEMPLATE_PACKAGE_ID,
  workshopCharacter,
  workshopEntryUuid,
  workshopLore,
  type WorkshopDatasetFixture,
} from '@/shared/testing/workshop-datasets';

const cacheLife = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ cacheLife }));
vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    notFound: () => {
      throw new Error('NEXT_NOT_FOUND');
    },
  });
});

import { createWorkshopDatasets } from './workshop-datasets';

const NEVER_STORED = { stale: 0, revalidate: 0, expire: 0 };

const lin = workshopCharacter({ index: 1, title: 'Lin', aliases: ['Little Lin'] });
const sect = workshopLore({ index: 2, title: 'Sky Sect', category: 'Factions' });
const city = workshopLore({ index: 3, title: 'Sky City', category: 'Places' });
const elder = workshopLore({ index: 4, title: 'Elder Hall', category: 'Factions' });
const template: WorkshopDatasetFixture = {
  packageId: TEMPLATE_PACKAGE_ID,
  title: 'Template Characters',
  documents: [lin, sect, city, elder],
};

let memory: MemoryWikiDatasetStore;

function datasets() {
  return createWorkshopDatasets(createWikiDatasetReader({ store: memory }));
}

beforeEach(() => {
  cacheLife.mockReset();
  memory = createMemoryWikiDatasetStore();
  publishWorkshopDatasets(memory, [template]);
});

describe('Workshop content of the request catalog', () => {
  it('finds an entry and its package only as the kind it is published as', async () => {
    const found = await datasets().requireEntry(workshopEntryUuid(1), 'character');
    expect(found.document).toEqual(lin);
    expect(found.workshopPackage).toMatchObject({ packageId: TEMPLATE_PACKAGE_ID, title: 'Template Characters' });

    await expect(datasets().requireEntry(workshopEntryUuid(2), 'character')).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(datasets().requireEntry(workshopEntryUuid(1), 'lore')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it('resolves the entries a document cites to what the catalog shows now', async () => {
    const citing = {
      ...city,
      sources: [
        ...city.sources,
        { kind: 'entry' as const, datasetId: workshopWikiDatasetId(TEMPLATE_PACKAGE_ID), id: sect.id, entryKind: 'lore' as const },
        // Published as Lore, so a character citation of the same ID names nothing.
        { kind: 'entry' as const, datasetId: workshopWikiDatasetId(TEMPLATE_PACKAGE_ID), id: elder.id, entryKind: 'character' as const },
        // The catalog lists no such Dataset.
        { kind: 'entry' as const, datasetId: 'builtin:v54', id: 'wiki:42', entryKind: 'character' as const },
      ],
    };
    publishWorkshopDatasets(memory, [{ ...template, documents: [lin, sect, citing, elder] }]);

    const found = await datasets().requireEntry(workshopEntryUuid(3), 'lore');
    expect(found.citedEntries).toEqual([{
      presentation: { kind: 'workshop', packageId: TEMPLATE_PACKAGE_ID, title: 'Template Characters' },
      summary: expect.objectContaining({ id: sect.id, kind: 'lore', title: 'Sky Sect', category: 'Factions' }),
    }]);
    expect((await datasets().requireEntry(workshopEntryUuid(1), 'character')).citedEntries).toEqual([]);
  });

  it('reads the Datasets a document cites together and keeps the order it cites them in', async () => {
    const cite = (packageId: string, id: string) => (
      { kind: 'entry' as const, datasetId: workshopWikiDatasetId(packageId), id, entryKind: 'lore' as const }
    );
    const secondPackage = 'dlc:daoyuan.second_pack';
    publishWorkshopDatasets(memory, [
      { ...template, documents: [{ ...city, sources: [...city.sources, cite(MOD_PACKAGE_ID, sect.id), cite(secondPackage, elder.id)] }] },
      { packageId: MOD_PACKAGE_ID, title: 'First cited', documents: [sect] },
      { packageId: secondPackage, title: 'Second cited', documents: [elder] },
    ]);
    const { datasets: listed } = await createWikiDatasetReader({ store: memory }).catalog();
    const manifestOf = (packageId: string) => wikiDatasetKeys.dataset(
      listed.find(({ datasetId }) => datasetId === workshopWikiDatasetId(packageId))!.manifest,
    );
    // The first cited manifest arrives only once the second one was asked for.
    const secondAsked = Promise.withResolvers<void>();
    const content = createWorkshopDatasets(createWikiDatasetReader({
      store: {
        ...memory,
        async getReferenced(key) {
          if (key === manifestOf(secondPackage)) secondAsked.resolve();
          if (key === manifestOf(MOD_PACKAGE_ID)) await secondAsked.promise;
          return memory.getReferenced(key);
        },
      },
    }));

    const found = await content.requireEntry(workshopEntryUuid(3), 'lore');
    expect(found.citedEntries.map(({ summary }) => summary.id)).toEqual([sect.id, elder.id]);
  });

  it('names the releases an entry has a document of and reads its edition of an earlier one', async () => {
    const earlier = workshopCharacter({ index: 1, title: 'Lin', body: 'Lin of 1.1.0', version: '1.1.0' });
    const first = workshopCharacter({ index: 1, title: 'Lin', body: 'Lin of 1.0.0', version: '1.0.0' });
    publishWorkshopDatasets(memory, [{ ...template, editions: [earlier, first] }]);

    const current = await datasets().requireEntry(workshopEntryUuid(1), 'character');
    expect(current.document).toEqual(lin);
    expect(current.releases).toEqual(['1.2.0', '1.1.0', '1.0.0']);
    expect((await datasets().requireEntry(workshopEntryUuid(2), 'lore')).releases).toEqual(['1.2.0']);

    const edition = await datasets().requireEntryEdition(workshopEntryUuid(1), 'character', '1.0.0');
    expect(edition.document).toEqual(first);
    expect(edition.releases).toEqual(current.releases);
    // An edition is of an earlier release: the entry's own release is its route's document.
    for (const version of ['1.2.0', '0.9.0']) {
      await expect(datasets().requireEntryEdition(workshopEntryUuid(1), 'character', version)).rejects.toThrow('NEXT_NOT_FOUND');
    }
    await expect(datasets().requireEntryEdition(workshopEntryUuid(1), 'lore', '1.0.0')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it('answers an unpublished entry with a stored 404', async () => {
    await expect(datasets().requireEntry(workshopEntryUuid(99), 'lore')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it('answers segments that cannot name an entry with a 404 that is never stored', async () => {
    for (const segment of ['42', workshopEntryUuid(1).toUpperCase()]) {
      cacheLife.mockReset();
      await expect(datasets().requireEntry(segment, 'character')).rejects.toThrow('NEXT_NOT_FOUND');
      expect(cacheLife).toHaveBeenCalledWith(NEVER_STORED);
    }
    // Rejected before any read.
    expect(memory.pointerReads).toBe(0);
  });

  it('reads the same subjects for metadata without answering 404', async () => {
    await expect(datasets().findSubject(workshopEntryUuid(2), 'lore')).resolves.toMatchObject({ document: sect });
    await expect(datasets().findSubject(workshopEntryUuid(2), 'character')).resolves.toBeNull();
    await expect(datasets().findSubject('v55', 'character')).resolves.toBeNull();
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it('reads the catalog\'s index of each kind across packages', async () => {
    const mod: WorkshopDatasetFixture = {
      packageId: MOD_PACKAGE_ID,
      title: 'Sky City',
      documents: [workshopCharacter({ index: 5, title: 'Mayor' })],
    };
    publishWorkshopDatasets(memory, [template, mod]);

    const characters = await datasets().findIndex('character');
    expect(characters?.characters.map(({ title, packageId }) => [title, packageId]))
      .toEqual([['Lin', TEMPLATE_PACKAGE_ID], ['Mayor', MOD_PACKAGE_ID]]);
    expect(characters?.packages.map(({ packageId }) => packageId)).toEqual([TEMPLATE_PACKAGE_ID, MOD_PACKAGE_ID]);
    // An index lists only the packages with an entry in it.
    const lore = await datasets().findIndex('lore');
    expect(lore?.packages).toEqual([{ packageId: TEMPLATE_PACKAGE_ID, title: 'Template Characters' }]);
    expect(lore?.lore.map(({ title, category }) => [title, category]))
      .toEqual([['Sky Sect', 'Factions'], ['Sky City', 'Places'], ['Elder Hall', 'Factions']]);
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it('reads no index from a catalog without Workshop Datasets', async () => {
    publishWorkshopDatasets(memory, []);
    await expect(datasets().findIndex('character')).resolves.toBeNull();
    await expect(datasets().findIndex('lore')).resolves.toBeNull();
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it('drops an entry the Dataset no longer lists', async () => {
    publishWorkshopDatasets(memory, [{ ...template, documents: [sect, city] }]);

    await expect(datasets().requireEntry(workshopEntryUuid(1), 'character')).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(datasets().requireEntry(workshopEntryUuid(4), 'lore')).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(datasets().findIndex('character')).resolves.toEqual({ packages: [], characters: [] });
  });

  it('fails with the retryable reader error when referenced bytes are unusable', async () => {
    const dataset = (await createWikiDatasetReader({ store: memory }).dataset(workshopWikiDatasetId(TEMPLATE_PACKAGE_ID)))!;
    memory.values.delete(wikiDatasetKeys.entry(dataset.entries[0]!.document));
    await expect(datasets().requireEntry(workshopEntryUuid(1), 'character'))
      .rejects.toBeInstanceOf(WikiDatasetUnavailableError);

    memory.values.delete(wikiDatasetKeys.dataset(dataset.manifestRevision));
    const fresh = createWorkshopDatasets(createWikiDatasetReader({ store: memory }));
    await expect(fresh.requireEntry(workshopEntryUuid(2), 'lore')).rejects.toBeInstanceOf(WikiDatasetUnavailableError);

    memory.pointer = null;
    await expect(fresh.findIndex('character')).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
  });
});
