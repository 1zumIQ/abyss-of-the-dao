// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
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

describe('Workshop Datasets of the request catalog', () => {
  it('finds a package by its encoded or decoded route segment', async () => {
    for (const segment of [encodeURIComponent(TEMPLATE_PACKAGE_ID), TEMPLATE_PACKAGE_ID]) {
      const found = await datasets().requirePackage(segment);
      expect(found).toMatchObject({ packageId: TEMPLATE_PACKAGE_ID, title: 'Template Characters' });
      expect(found.characters.map(({ title }) => title)).toEqual(['Lin']);
      // Categories keep the order of their first entry; entries keep manifest order.
      expect(found.loreCategories.map(({ category, entries }) => [category, entries.map(({ title }) => title)]))
        .toEqual([['Factions', ['Sky Sect', 'Elder Hall']], ['Places', ['Sky City']]]);
    }
  });

  it('finds an entry and its package only as the kind it is published as', async () => {
    const found = await datasets().requireEntry(workshopEntryUuid(1), 'character');
    expect(found.document).toEqual(lin);
    expect(found.workshopPackage.packageId).toBe(TEMPLATE_PACKAGE_ID);
    expect(found.summary).toMatchObject({ id: lin.id, kind: 'character', title: 'Lin' });

    await expect(datasets().requireEntry(workshopEntryUuid(2), 'character')).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(datasets().requireEntry(workshopEntryUuid(1), 'lore')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it('answers an unpublished package or entry with a stored 404', async () => {
    await expect(datasets().requirePackage(encodeURIComponent(MOD_PACKAGE_ID))).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(datasets().requireEntry(workshopEntryUuid(99), 'lore')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it('answers segments that cannot name a package or entry with a 404 that is never stored', async () => {
    for (const read of [
      () => datasets().requirePackage('v55'),
      () => datasets().requirePackage('mod%3Aauthor.pack'),
      () => datasets().requireEntry('42', 'character'),
      () => datasets().requireEntry(workshopEntryUuid(1).toUpperCase(), 'character'),
    ]) {
      cacheLife.mockReset();
      await expect(read()).rejects.toThrow('NEXT_NOT_FOUND');
      expect(cacheLife).toHaveBeenCalledWith(NEVER_STORED);
    }
    // Rejected before any read.
    expect(memory.pointerReads).toBe(0);
  });

  it('reads the same entries for metadata without answering 404', async () => {
    await expect(datasets().findPackage(TEMPLATE_PACKAGE_ID)).resolves.toMatchObject({ title: 'Template Characters' });
    await expect(datasets().findEntry(workshopEntryUuid(2), 'lore')).resolves.toMatchObject({ document: sect });
    await expect(datasets().findPackage('v55')).resolves.toBeNull();
    await expect(datasets().findPackage(encodeURIComponent(MOD_PACKAGE_ID))).resolves.toBeNull();
    await expect(datasets().findEntry(workshopEntryUuid(2), 'character')).resolves.toBeNull();
    await expect(createWorkshopDatasets(null).findEntry(workshopEntryUuid(2), 'lore')).resolves.toBeNull();
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it('publishes nothing on deployment assets', async () => {
    const assets = createWorkshopDatasets(null);
    await expect(assets.requirePackage(encodeURIComponent(TEMPLATE_PACKAGE_ID))).rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).toHaveBeenCalledWith(NEVER_STORED);
    cacheLife.mockReset();
    await expect(assets.requireEntry(workshopEntryUuid(1), 'character')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).toHaveBeenCalledWith(NEVER_STORED);
    await expect(assets.list()).resolves.toEqual([]);
  });

  it('drops an entry the Dataset no longer lists from lists and details', async () => {
    publishWorkshopDatasets(memory, [{ ...template, documents: [sect, city] }]);

    const found = await datasets().requirePackage(TEMPLATE_PACKAGE_ID);
    expect(found.characters).toEqual([]);
    expect(found.loreCategories.map(({ category }) => category)).toEqual(['Factions', 'Places']);
    await expect(datasets().requireEntry(workshopEntryUuid(1), 'character')).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(datasets().requireEntry(workshopEntryUuid(4), 'lore')).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('lists the published Workshop Datasets and skips builtin ones', async () => {
    const mod: WorkshopDatasetFixture = {
      packageId: MOD_PACKAGE_ID,
      title: 'Sky City',
      documents: [workshopCharacter({ index: 5, title: 'Mayor' })],
    };
    publishWorkshopDatasets(memory, [template, mod]);
    expect((await datasets().list()).map(({ packageId }) => packageId)).toEqual([TEMPLATE_PACKAGE_ID, MOD_PACKAGE_ID]);

    publishWorkshopDatasets(memory, []);
    await expect(datasets().list()).resolves.toEqual([]);
    await expect(datasets().requirePackage(TEMPLATE_PACKAGE_ID)).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('fails with the retryable reader error when referenced bytes are unusable', async () => {
    const found = await datasets().requirePackage(TEMPLATE_PACKAGE_ID);
    memory.values.delete(wikiDatasetKeys.entry(found.characters[0]!.document));
    await expect(datasets().requireEntry(workshopEntryUuid(1), 'character'))
      .rejects.toBeInstanceOf(WikiDatasetUnavailableError);

    memory.values.delete(wikiDatasetKeys.dataset(found.dataset.manifestRevision));
    const fresh = createWorkshopDatasets(createWikiDatasetReader({ store: memory }));
    await expect(fresh.requirePackage(TEMPLATE_PACKAGE_ID)).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
    await expect(fresh.list()).rejects.toBeInstanceOf(WikiDatasetUnavailableError);

    memory.pointer = null;
    await expect(fresh.requireEntry(workshopEntryUuid(1), 'character'))
      .rejects.toBeInstanceOf(WikiDatasetUnavailableError);
  });
});
