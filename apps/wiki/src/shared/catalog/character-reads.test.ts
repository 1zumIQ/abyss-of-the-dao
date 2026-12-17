import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCatalogReader } from './reader';
import { generatedCatalogSource } from '@daoyuan/data/server';
import type { CatalogSource } from '@daoyuan/data/server/catalog';

const {
  findDatasetCharacterByName,
  getAllKnownCharacterLinks,
  getCharacterNavigationEntries,
  getCharacterRouteContext,
  getCharacterVersionAvailability,
  getVersionDataset,
  resolveCharacterRouteName,
} = createCatalogReader({ source: generatedCatalogSource, assetOrigin: () => null });

describe('character query', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads a full version dataset from generated modules without self-fetching public data', async () => {
    const fetchMock = vi.fn(async () => {
      throw new Error('character query must not fetch public data');
    });
    vi.stubGlobal('fetch', fetchMock);

    const dataset = await getVersionDataset('v51');

    expect(dataset.sourceVersion).toBe('v51');
    expect(dataset.characters).toHaveLength(dataset.stats.characterCount);
    expect(dataset.characters.find(
      (character) => character.name === '林若悠',
    )?.images[0]).toMatchObject({
      width: expect.any(Number),
      height: expect.any(Number),
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects non-published versions', async () => {
    await expect(getVersionDataset('latest')).rejects.toThrow('Invalid version');
    await expect(resolveCharacterRouteName('bad', '林若悠')).rejects.toThrow('Invalid version');
  });

  it('resolves names and aliases to the canonical character', async () => {
    await expect(resolveCharacterRouteName('v51', '林若悠')).resolves.toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'name',
    });
    await expect(resolveCharacterRouteName('v51', '玉灵宫圣女')).resolves.toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'alias',
    });
    await expect(findDatasetCharacterByName('v51', '玉灵宫圣女')).resolves.toMatchObject({
      name: '林若悠',
    });
    await expect(resolveCharacterRouteName('v51', '不存在的人物')).resolves.toBeNull();
  });

  it('exposes character-owned navigation and published availability projections', async () => {
    const navigation = await getCharacterNavigationEntries('v51');
    expect(navigation).toContainEqual(expect.objectContaining({ name: '林若悠' }));

    await expect(getCharacterVersionAvailability('玉灵宫圣女')).resolves.toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'alias',
      versions: expect.arrayContaining(['v51']),
    });

    const links = await getAllKnownCharacterLinks();
    expect(links).toContainEqual(expect.objectContaining({
      name: '林若悠',
      aliases: expect.arrayContaining(['玉灵宫圣女']),
    }));
  });

  it('gives names priority over aliases and keeps different permanent IDs out of the same version list', async () => {
    const source: CatalogSource = {
      ...generatedCatalogSource,
      loadDatasetIndex: async (version) => {
        const index = await generatedCatalogSource.loadDatasetIndex(version);
        const [first, second] = index.characters;
        return {
          ...index,
          characters: [
            { ...first!, name: 'First', aliases: ['River'] },
            ...(version === 'v53' ? [{ ...second!, name: 'River', aliases: ['Stream'] }] : []),
          ],
        };
      },
    };
    const reader = createCatalogReader({ source, assetOrigin: () => null, publishedVersions: async () => ['v51', 'v53'] });
    await expect(reader.getCharacterVersionAvailability('River')).resolves.toEqual({
      canonicalName: 'River', matchedBy: 'name', versions: ['v53'], aliases: ['Stream'],
    });
    const index = await source.loadDatasetIndex('v53');
    const character = await reader.findDatasetCharacterByName('v53', 'River');
    expect(character?.id).toBe(index.characters[1]!.id);
  });

  it('enumerates only the versions the deployment publishes', async () => {
    const reader = createCatalogReader({
      source: generatedCatalogSource,
      assetOrigin: () => null,
      publishedVersions: async () => ['v51', 'v53'],
    });

    await expect(reader.getCharacterVersionAvailability('林若悠')).resolves.toMatchObject({
      versions: ['v51', 'v53'],
    });
  });

  it('composes the character-owned route context for scene projections', async () => {
    await expect(getCharacterRouteContext('v51', '玉灵宫圣女')).resolves.toMatchObject({
      canonicalName: '林若悠',
      matchedBy: 'alias',
      versionsWithCharacter: expect.arrayContaining(['v51']),
      charactersForNavigation: expect.arrayContaining([
        expect.objectContaining({ name: '林若悠' }),
      ]),
    });
    await expect(getCharacterRouteContext('v51', '不存在的人物')).resolves.toBeNull();
  });

  it('reads each catalog value once per request across metadata and page reads', async () => {
    const reads: string[] = [];
    const counted: CatalogSource = {
      ...generatedCatalogSource,
      loadDatasetIndex: async (version) => {
        reads.push(`index:${version}`);
        return generatedCatalogSource.loadDatasetIndex(version);
      },
      loadDatasetCharacter: async (version, id) => {
        reads.push(`character:${version}:${id}`);
        return generatedCatalogSource.loadDatasetCharacter(version, id);
      },
    };
    const request = new Map<string, Promise<unknown>>();
    const reader = createCatalogReader({
      source: counted,
      assetOrigin: () => null,
      publishedVersions: async () => ['v51', 'v53'],
      shareInRequest: <T>(key: string, load: () => Promise<T>) => {
        if (!request.has(key)) request.set(key, load());
        return request.get(key) as Promise<T>;
      },
    });

    // generateMetadata and the page resolve the same route in one request.
    const [metadataResolution, context] = await Promise.all([
      reader.resolveCharacterRouteName('v51', '林若悠'),
      reader.getCharacterRouteContext('v51', '林若悠'),
    ]);

    expect(metadataResolution?.canonicalName).toBe('林若悠');
    expect(context?.versionsWithCharacter).toEqual(['v51', 'v53']);
    expect(reads.filter((read) => read === 'index:v51')).toHaveLength(1);
    expect(reads.filter((read) => read === 'index:v53')).toHaveLength(1);
    expect(reads.filter((read) => read.startsWith('character:'))).toHaveLength(1);
  });
});
