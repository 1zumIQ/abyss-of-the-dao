// @vitest-environment node

import { beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { createWikiDatasetReader } from '@daoyuan/data/dataset-reader';
import {
  createMemoryWikiDatasetStore,
  listProducedWikiDatasets,
  producedWikiDatasetValues,
  type MemoryWikiDatasetStore,
} from '@daoyuan/data/testing/wiki-dataset-store';
import { produceBuiltinWikiDatasets, type ProducedBuiltinWikiDataset } from '@daoyuan/data/wiki-datasets';

import {
  modalCharacterAssetCodec,
  wikiCatalogAssetReferenceSchema,
} from '@/features/modal/assets/contracts';
import {
  loadModalCatalogIndexes,
  projectModalCharacterAsset,
  projectModalLinksAsset,
  requireModalVersionIndex,
  type ModalCatalogIndexes,
} from '@/features/modal/assets/projection';
import { generatedCatalogSource } from '@daoyuan/data/server';

import {
  getPublishedModalCharacterAssetResponse,
  getPublishedModalLinksAssetResponse,
  resolvePublishedModalCharacterAsset,
  type PublishedModalAssetContext,
} from './published';

const gitRevision = '0123456789abcdef0123456789abcdef01234567';
const assetOrigin = 'https://assets.example';

let produced: readonly ProducedBuiltinWikiDataset[];
let generatedIndexes: ModalCatalogIndexes;
let memory: MemoryWikiDatasetStore;
let catalogRevision: string;
let context: PublishedModalAssetContext;

function manifestOf(version: string): string {
  return produced.find((dataset) => dataset.version === version)!.manifestRevision;
}

/** `/api/v1/catalog/modal/...` pathname segments as the route handlers receive them. */
async function serve(pathname: string): Promise<Response> {
  const segments = pathname.split('/').slice(5);
  return segments[0] === 'characters'
    ? getPublishedModalCharacterAssetResponse(context, { catalog: segments[1]!, version: segments[2]!, asset: segments[3]! })
    : getPublishedModalLinksAssetResponse(context, { manifest: segments[1]!, asset: segments[2]! });
}

beforeAll(async () => {
  produced = await produceBuiltinWikiDatasets({ sourceRevision: () => gitRevision });
  generatedIndexes = await loadModalCatalogIndexes(generatedCatalogSource, PUBLISHED_VERSION_KEYS);
}, 120_000);

beforeEach(() => {
  memory = createMemoryWikiDatasetStore(producedWikiDatasetValues(produced));
  catalogRevision = memory.publish(listProducedWikiDatasets(produced));
  context = { reader: createWikiDatasetReader({ store: memory }), assetOrigin };
});

describe('published Modal assets', () => {
  it('serve every character of every version as the generated catalog projects it', async () => {
    for (const version of PUBLISHED_VERSION_KEYS) {
      const links = await projectModalLinksAsset(generatedCatalogSource, version);
      let linksPathname: string | undefined;
      for (const entry of requireModalVersionIndex(generatedIndexes, version).characters) {
        const published = await resolvePublishedModalCharacterAsset(context, version, entry.name);
        expect(published).toMatchObject({ kind: 'found', version, canonicalName: entry.name, matchedBy: 'name' });
        if (published?.kind !== 'found') throw new Error('Expected a published Modal character');
        const character = await projectModalCharacterAsset(
          generatedCatalogSource, generatedIndexes, version, entry.id, entry.name, assetOrigin,
        );
        expect(wikiCatalogAssetReferenceSchema.parse(published.characterAsset)).toEqual(published.characterAsset);
        expect(published.characterAsset).toEqual({
          pathname: `/api/v1/catalog/modal/characters/${catalogRevision}/${version}/${entry.id}.${character.revision.slice(7)}.json`,
          identity: { sourceVersion: version, revision: character.revision },
        });
        expect(published.linksAsset).toEqual({
          pathname: `/api/v1/catalog/modal/links/${manifestOf(version)}/${version}.${links.revision.slice(7)}.json`,
          identity: { sourceVersion: version, revision: links.revision },
        });
        linksPathname = published.linksAsset.pathname;

        const served = await serve(published.characterAsset.pathname);
        expect(served.status).toBe(200);
        expect(await served.text()).toBe(character.body);
      }
      const served = await serve(linksPathname!);
      expect(served.status).toBe(200);
      expect(await served.text()).toBe(links.body);
    }
  }, 300_000);

  it('resolves aliases, missing versions and unknown names as route descriptors', async () => {
    const found = await resolvePublishedModalCharacterAsset(context, 'v53', '玉灵宫圣女');
    expect(found).toMatchObject({ kind: 'found', version: 'v53', canonicalName: '林若悠', matchedBy: 'alias' });
    // A descriptor references the assets; it carries none of their data.
    expect(found).not.toHaveProperty('character');
    expect(found).not.toHaveProperty('charactersForNavigation');

    await expect(resolvePublishedModalCharacterAsset(context, 'v52', '玄曦')).resolves.toEqual({
      kind: 'missing-in-version',
      version: 'v52',
      canonicalName: '玄曦',
      matchedBy: 'name',
      // Later releases may add versions; the published history stays.
      versionsWithCharacter: expect.arrayContaining(['v53', 'v54', 'v55']),
      aliases: expect.any(Array),
    });
    for (const name of ['不存在的人物', 'toString', 'constructor', '__proto__']) {
      await expect(resolvePublishedModalCharacterAsset(context, 'v53', name)).resolves.toBeNull();
    }
  });

  it('projects character images through the given asset origin', async () => {
    const found = await resolvePublishedModalCharacterAsset(context, 'v53', '林若悠');
    if (found?.kind !== 'found') throw new Error('Expected a published Modal character');
    const response = await serve(found.characterAsset.pathname);
    const { character } = modalCharacterAssetCodec.decodeJson(await response.text()).data;
    const imageUrls = character.images.flatMap((image) => [image.url, image.og.url]);

    expect(imageUrls.length).toBeGreaterThan(0);
    expect(imageUrls.every((url) => new URL(url).origin === assetOrigin)).toBe(true);
  });

  it('names only the versions the pinned catalog publishes, and serves that projection', async () => {
    const withoutV49 = memory.publish(listProducedWikiDatasets(produced.filter(({ version }) => version !== 'v49')));
    const found = await resolvePublishedModalCharacterAsset(context, 'v53', '林若悠');
    if (found?.kind !== 'found') throw new Error('Expected a published Modal character');
    const entry = requireModalVersionIndex(generatedIndexes, 'v53').characters.find(({ name }) => name === '林若悠')!;
    const everyVersion = await projectModalCharacterAsset(
      generatedCatalogSource, generatedIndexes, 'v53', entry.id, entry.name, assetOrigin,
    );
    expect(found.characterAsset.pathname).toContain(`/characters/${withoutV49}/v53/`);
    expect(found.characterAsset.identity.revision).not.toBe(everyVersion.revision);

    const response = await serve(found.characterAsset.pathname);
    expect(response.status).toBe(200);
    const body = JSON.parse(await response.text()) as { data: { versionsWithCharacter: string[] } };
    expect(body.data.versionsWithCharacter).not.toContain('v49');
    expect(body.data.versionsWithCharacter).toContain('v53');
    await expect(resolvePublishedModalCharacterAsset(context, 'v49', '林若悠'))
      .rejects.toMatchObject({ name: 'WikiDatasetNotListedError' });
  });

  it('serves a pinned asset with immutable headers after the pointer moves on', async () => {
    const found = await resolvePublishedModalCharacterAsset(context, 'v53', '林若悠');
    if (found?.kind !== 'found') throw new Error('Expected a published Modal character');
    memory.publish([]);

    for (const reference of [found.characterAsset, found.linksAsset]) {
      const response = await serve(reference.pathname);
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toContain('immutable');
      expect(response.headers.get('ETag')).toBe(`W/"${reference.identity.revision}"`);
    }
  });

  it('answers a pin past retention with 410 and a mismatched asset with 404, uncached', async () => {
    const found = await resolvePublishedModalCharacterAsset(context, 'v53', '林若悠');
    if (found?.kind !== 'found') throw new Error('Expected a published Modal character');
    const character = found.characterAsset.pathname;
    const links = found.linksAsset.pathname;
    const gone = 'e'.repeat(64);
    const digest = /\.([a-f0-9]{64})\.json$/u.exec(character)![1]!;
    const linksDigest = /\.([a-f0-9]{64})\.json$/u.exec(links)![1]!;

    for (const [pathname, status] of [
      [character.replace(catalogRevision, gone), 410],
      [links.replace(manifestOf('v53'), gone), 410],
      [character.replace(digest, '0'.repeat(64)), 404],
      [links.replace(linksDigest, '0'.repeat(64)), 404],
      [character.replace(/\/\d+\./u, '/999999.'), 404],
      [character.replace('/v53/', '/v999/'), 404],
      [links.replace(manifestOf('v53'), manifestOf('v54')), 404],
      [character.replace(catalogRevision, 'latest'), 404],
    ] as const) {
      const response = await serve(pathname);
      expect({ pathname, status: response.status }).toEqual({ pathname, status });
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    // Pins come from request URLs, so their misses are cached briefly.
    expect(memory.requestedReads).toEqual(expect.arrayContaining([
      `wiki:catalog:${gone}`,
      `wiki:dataset:${gone}`,
    ]));
  });

  it('answers a catalog that does not list the version with 404', async () => {
    const found = await resolvePublishedModalCharacterAsset(context, 'v53', '林若悠');
    if (found?.kind !== 'found') throw new Error('Expected a published Modal character');
    const withoutV53 = memory.publish(listProducedWikiDatasets(produced.filter(({ version }) => version !== 'v53')));
    const response = await serve(found.characterAsset.pathname.replace(catalogRevision, withoutV53));
    expect(response.status).toBe(404);
  });
});
