// @vitest-environment node

import { loadPublishedDatasetIndexes, type PublishedDatasetIndexes } from '@/shared/catalog/character-availability';
import { runPromise } from '@daoyuan/effect-kit/run';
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
} from '@/features/modal/assets/contracts';
import {
  projectModalCharacterAsset,
  projectModalLinksAsset,
  requireModalVersionIndex,
} from '@/features/modal/assets/projection';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';

import {
  getPinnedModalCharacterAssetResponse,
  getPublishedModalCharacterAssetResponse,
  getPublishedModalLinksAssetResponse,
  resolvePublishedModalCharacterAsset,
  type PublishedModalAssetContext,
} from './published';

const gitRevision = '0123456789abcdef0123456789abcdef01234567';
const assetOrigin = 'https://assets.example';

let produced: readonly ProducedBuiltinWikiDataset[];
let generatedIndexes: PublishedDatasetIndexes;
let memory: MemoryWikiDatasetStore;
let catalogRevision: string;
let context: PublishedModalAssetContext;

function manifestOf(version: string): string {
  return produced.find((dataset) => dataset.version === version)!.manifestRevision;
}

/** `/api/v1/catalog/modal/...` pathname segments as the route handlers receive them. */
async function serve(pathname: string): Promise<Response> {
  const segments = pathname.split('/').slice(5);
  if (segments[0] === 'builtin-characters') {
    return getPublishedModalCharacterAssetResponse(context, { version: segments[1]!, asset: segments[2]! });
  }
  return segments[0] === 'characters'
    ? getPinnedModalCharacterAssetResponse(context, { catalog: segments[1]!, version: segments[2]!, asset: segments[3]! })
    : getPublishedModalLinksAssetResponse(context, { manifest: segments[1]!, asset: segments[2]! });
}

/** The URL a page of an earlier deployment issued for a character asset of `catalog`. */
function pinnedCharacterPath(catalog: string, pathname: string): string {
  return pathname.replace('/builtin-characters/', `/characters/${catalog}/`);
}

/** A catalog of the same builtin Datasets beside different Workshop content, as a Workshop publication writes it. */
function publishWorkshopChange(fingerprint: string): string {
  return memory.publish(listProducedWikiDatasets(produced), fingerprint);
}

beforeAll(async () => {
  produced = await produceBuiltinWikiDatasets({ sourceRevision: () => gitRevision });
  generatedIndexes = await runPromise(loadPublishedDatasetIndexes(generatedCatalogSource, PUBLISHED_VERSION_KEYS));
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
        expect(published).toMatchObject({ kind: 'found', version, canonicalName: entry.name });
        if (published?.kind !== 'found') throw new Error('Expected a published Modal character');
        const character = await projectModalCharacterAsset(
          generatedCatalogSource, generatedIndexes, version, entry.id, entry.name, assetOrigin,
        );
        expect(published.characterAsset).toEqual({
          pathname: `/api/v1/catalog/modal/builtin-characters/${version}/${entry.id}.${character.revision.slice(7)}.json`,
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
    expect(found).toMatchObject({ kind: 'found', version: 'v53', canonicalName: '林若悠' });
    // A descriptor references the assets; it carries none of their data.
    expect(found).not.toHaveProperty('character');
    expect(found).not.toHaveProperty('charactersForNavigation');

    await expect(resolvePublishedModalCharacterAsset(context, 'v52', '玄曦')).resolves.toEqual({
      kind: 'missing-in-version',
      version: 'v52',
      canonicalName: '玄曦',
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

  it('never reuses a character body across asset origins, but shares its version links', async () => {
    const found = await resolvePublishedModalCharacterAsset(context, 'v53', '林若悠');
    context = { ...context, assetOrigin: 'https://other.example' };
    const changed = await resolvePublishedModalCharacterAsset(context, 'v53', '林若悠');
    if (found?.kind !== 'found' || changed?.kind !== 'found') throw new Error('Expected the published character');

    expect(changed.linksAsset).toEqual(found.linksAsset);
    expect((await serve(found.characterAsset.pathname)).status).toBe(410);
    expect((await serve(changed.characterAsset.pathname)).status).toBe(200);
  });

  it('names only the versions the pinned catalog publishes, and serves that projection', async () => {
    const withoutV49 = memory.publish(listProducedWikiDatasets(produced.filter(({ version }) => version !== 'v49')));
    const found = await resolvePublishedModalCharacterAsset(context, 'v53', '林若悠');
    if (found?.kind !== 'found') throw new Error('Expected a published Modal character');
    const entry = requireModalVersionIndex(generatedIndexes, 'v53').characters.find(({ name }) => name === '林若悠')!;
    const everyVersion = await projectModalCharacterAsset(
      generatedCatalogSource, generatedIndexes, 'v53', entry.id, entry.name, assetOrigin,
    );
    expect(withoutV49).not.toBe(catalogRevision);
    expect(found.characterAsset.identity.revision).not.toBe(everyVersion.revision);
    expect(found.characterAsset.pathname).toContain(`/builtin-characters/v53/${entry.id}.${found.characterAsset.identity.revision.slice(7)}.json`);

    const response = await serve(found.characterAsset.pathname);
    expect(response.status).toBe(200);
    const body = JSON.parse(await response.text()) as { data: { versionsWithCharacter: string[] } };
    expect(body.data.versionsWithCharacter).not.toContain('v49');
    expect(body.data.versionsWithCharacter).toContain('v53');
    await expect(resolvePublishedModalCharacterAsset(context, 'v49', '林若悠'))
      .rejects.toMatchObject({ name: 'WikiDatasetNotListedError' });
  });

  it('keeps a character reference across Workshop-only catalogs and serves it after the issuing catalog leaves retention', async () => {
    const found = await resolvePublishedModalCharacterAsset(context, 'v53', '林若悠');
    if (found?.kind !== 'found') throw new Error('Expected a published Modal character');
    const later = publishWorkshopChange('a'.repeat(64));
    expect(later).not.toBe(catalogRevision);
    await expect(resolvePublishedModalCharacterAsset(context, 'v53', '林若悠')).resolves.toEqual(found);

    // Retention deletes the catalog that was current when the page rendered.
    memory.values.delete(`wiki:catalog:${catalogRevision}`);
    for (const reference of [found.characterAsset, found.linksAsset]) {
      const response = await serve(reference.pathname);
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toContain('immutable');
      expect(response.headers.get('ETag')).toBe(`W/"${reference.identity.revision}"`);
    }
  });

  it('gives a character a new reference when its builtin projection changes, and the superseded one is gone', async () => {
    const found = await resolvePublishedModalCharacterAsset(context, 'v53', '林若悠');
    if (found?.kind !== 'found') throw new Error('Expected a published Modal character');
    // Dropping v49 changes which versions have the character.
    memory.publish(listProducedWikiDatasets(produced.filter(({ version }) => version !== 'v49')));
    const changed = await resolvePublishedModalCharacterAsset(context, 'v53', '林若悠');
    if (changed?.kind !== 'found') throw new Error('Expected a published Modal character');

    expect(changed.characterAsset.pathname).not.toBe(found.characterAsset.pathname);
    expect((await serve(changed.characterAsset.pathname)).status).toBe(200);
    const superseded = await serve(found.characterAsset.pathname);
    expect(superseded.status).toBe(410);
    expect(superseded.headers.get('Cache-Control')).toBe('no-store');
    // The v53 Dataset is unchanged, so its links reference is too.
    expect(changed.linksAsset).toEqual(found.linksAsset);
  });

  it('serves an earlier deployment\'s catalog-pinned character URL from that catalog alone', async () => {
    const found = await resolvePublishedModalCharacterAsset(context, 'v53', '林若悠');
    if (found?.kind !== 'found') throw new Error('Expected a published Modal character');
    const pinned = pinnedCharacterPath(catalogRevision, found.characterAsset.pathname);
    memory.publish([]);

    const response = await serve(pinned);
    expect(response.status).toBe(200);
    expect(response.headers.get('ETag')).toBe(`W/"${found.characterAsset.identity.revision}"`);
    // The current catalog publishes no v53, so the digest-named URL is gone.
    expect((await serve(found.characterAsset.pathname)).status).toBe(410);
  });

  it('answers a catalog pin that does not list the version with 404', async () => {
    const found = await resolvePublishedModalCharacterAsset(context, 'v53', '林若悠');
    if (found?.kind !== 'found') throw new Error('Expected a published Modal character');
    const withoutV53 = memory.publish(listProducedWikiDatasets(produced.filter(({ version }) => version !== 'v53')));
    const response = await serve(pinnedCharacterPath(withoutV53, found.characterAsset.pathname));
    expect(response.status).toBe(404);
  });
});
