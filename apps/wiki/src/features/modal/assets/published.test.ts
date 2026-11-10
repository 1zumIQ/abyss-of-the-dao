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
  modalAssetsManifestSchema,
  wikiCatalogAssetReferenceSchema,
} from '@/features/modal/assets/contracts';
import { generateModalCatalogAssets, type GeneratedModalCatalogAssets } from '@/features/modal/assets/generate';
import { resolveModalCharacterAssetData } from '@/features/modal/assets/manifest';
import { modalAssetsManifest } from '@/features/modal/assets/generated/manifest';

import {
  getPublishedModalCharacterAssetResponse,
  getPublishedModalLinksAssetResponse,
  resolvePublishedModalCharacterAsset,
  type PublishedModalAssetContext,
} from './published';

const gitRevision = '0123456789abcdef0123456789abcdef01234567';
const assetOrigin = 'https://assets.example';

let produced: readonly ProducedBuiltinWikiDataset[];
let generated: GeneratedModalCatalogAssets;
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
  generated = await generateModalCatalogAssets({ assetOrigin });
}, 120_000);

beforeEach(() => {
  memory = createMemoryWikiDatasetStore(producedWikiDatasetValues(produced));
  catalogRevision = memory.publish(listProducedWikiDatasets(produced));
  context = { reader: createWikiDatasetReader({ store: memory }), assetOrigin };
});

describe('published Modal assets', () => {
  it('resolve every route as the generated manifest does, with pinned references to the same bodies', async () => {
    const generatedBodies = new Map(generated.assets.map(({ pathname, body }) => [pathname, body]));
    const linksServed = new Map<string, string>();
    const routeNames = Object.keys(modalAssetsManifest.routes);
    expect(modalAssetsManifestSchema.safeParse(generated.manifest).success).toBe(true);

    for (const version of PUBLISHED_VERSION_KEYS) {
      const bucket = generated.manifest.versions[version];
      for (const name of [...routeNames, '不存在的人物', 'toString']) {
        const published = await resolvePublishedModalCharacterAsset(context, version, name);
        const deployed = resolveModalCharacterAssetData(version, name);
        if (deployed === null || deployed.kind === 'missing-in-version') {
          expect(published).toEqual(deployed);
          continue;
        }
        expect(published).toMatchObject({
          kind: 'found',
          version,
          canonicalName: deployed.canonicalName,
          matchedBy: deployed.matchedBy,
        });
        if (published?.kind !== 'found') throw new Error('Expected a published Modal character');
        const characterReference = bucket.characters[deployed.canonicalName]!;
        expect(wikiCatalogAssetReferenceSchema.parse(published.characterAsset)).toEqual(published.characterAsset);
        expect(published.characterAsset.identity).toEqual(characterReference.identity);
        expect(published.linksAsset.identity).toEqual(bucket.linksAsset.identity);
        expect(published.characterAsset.pathname).toMatch(new RegExp(
          `^/api/v1/catalog/modal/characters/${catalogRevision}/${version}/\\d+\\.[a-f0-9]{64}\\.json$`,
          'u',
        ));
        expect(published.linksAsset.pathname).toBe(
          `/api/v1/catalog/modal/links/${manifestOf(version)}/${version}.${bucket.linksAsset.identity.revision.slice(7)}.json`,
        );

        if (published.matchedBy !== 'name') continue;
        const character = await serve(published.characterAsset.pathname);
        expect(character.status).toBe(200);
        expect(await character.text()).toBe(generatedBodies.get(characterReference.pathname));
        if (!linksServed.has(published.linksAsset.pathname)) {
          const links = await serve(published.linksAsset.pathname);
          expect(links.status).toBe(200);
          linksServed.set(published.linksAsset.pathname, await links.text());
        }
        expect(linksServed.get(published.linksAsset.pathname)).toBe(generatedBodies.get(bucket.linksAsset.pathname));
      }
    }
    expect(linksServed.size).toBe(PUBLISHED_VERSION_KEYS.length);
  }, 300_000);

  it('names only the versions the pinned catalog publishes, and serves that projection', async () => {
    const withoutV49 = memory.publish(listProducedWikiDatasets(produced.filter(({ version }) => version !== 'v49')));
    const found = await resolvePublishedModalCharacterAsset(context, 'v53', '林若悠');
    if (found?.kind !== 'found') throw new Error('Expected a published Modal character');
    const deployed = resolveModalCharacterAssetData('v53', '林若悠');
    if (deployed?.kind !== 'found') throw new Error('Expected a deployed Modal character');
    expect(found.characterAsset.pathname).toContain(`/characters/${withoutV49}/v53/`);
    expect(found.characterAsset.identity.revision).not.toBe(deployed.characterAsset.identity.revision);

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
