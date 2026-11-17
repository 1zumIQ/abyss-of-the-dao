// @vitest-environment node

import { webcrypto } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { CATALOG_SEARCH_SCOPES, WIKI_ENTRY_SEARCH_SCOPES } from '@daoyuan/content/search';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { wikiDatasetKeys, wikiDatasetManifestCodec } from '@daoyuan/content/wiki-dataset';
import { WORKSHOP_SEARCH_SOURCE } from '@daoyuan/content/workshop-search';
import type { WorkshopSearch } from '@daoyuan/content/workshop-search-build';
import { createWikiDatasetReader, WikiDatasetUnavailableError } from '@daoyuan/data/dataset-reader';
import { getServerCatalogSearchProvider } from '@daoyuan/data/search';
import { catalogSearchRevisions } from '@daoyuan/data/search-metadata';
import { generatedCatalogSearchAssets } from '@daoyuan/data/testing/search-assets';
import {
  createMemoryWikiDatasetStore,
  listProducedWikiDatasets,
  producedWikiDatasetValues,
  type MemoryWikiDatasetStore,
} from '@daoyuan/data/testing/wiki-dataset-store';
import { produceBuiltinWikiDatasets, type ProducedBuiltinWikiDataset } from '@daoyuan/data/wiki-datasets';
import { generatedCatalogSource } from '@daoyuan/data/server';

import {
  createRevisionSearchResourceLocator,
  getCatalogSearchResourceResponse,
  getSearchResourceResponse,
} from '@/shared/search/search-http';
import { getWikiCatalogSearchProvider, resetWikiCatalogSearchProvider } from '@/shared/search/search-provider';
import {
  buildFixtureWorkshopSearch,
  MOD_PACKAGE_ID,
  publishWorkshopDatasets,
  TEMPLATE_PACKAGE_ID,
  workshopCharacter,
  workshopLore,
  type WorkshopDatasetFixture,
} from '@/shared/testing/workshop-datasets';

import {
  createCurrentDatasetSearchAssets,
  createDatasetSearchResourceLocator,
  createWorkshopSearchResourceLocator,
  loadCatalogWorkshopSearchSession,
  loadDatasetSearchSession,
} from './dataset-search';

const gitRevision = '0123456789abcdef0123456789abcdef01234567';
const deploymentLocator = createRevisionSearchResourceLocator(generatedCatalogSearchAssets);

let produced: readonly ProducedBuiltinWikiDataset[];
let memory: MemoryWikiDatasetStore;

function manifestOf(version: string): string {
  return produced.find((dataset) => dataset.version === version)!.manifestRevision;
}

function compiledToken(version: (typeof REGISTERED_VERSION_KEYS)[number]): string {
  return catalogSearchRevisions[version].slice('sha256:'.length);
}

const resourceNames = [
  'manifest',
  ...CATALOG_SEARCH_SCOPES.flatMap((scope) => [`${scope}.orama`, `${scope}.legacy`]),
];

beforeAll(async () => {
  produced = await produceBuiltinWikiDatasets({ sourceRevision: () => gitRevision });
}, 120_000);

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto);
  memory = createMemoryWikiDatasetStore(producedWikiDatasetValues(produced));
  memory.publish(listProducedWikiDatasets(produced));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Dataset search resources', () => {
  it('serve the same bytes and validators as deployment assets for every registered version', async () => {
    const locate = createDatasetSearchResourceLocator(createWikiDatasetReader({ store: memory }));
    for (const version of REGISTERED_VERSION_KEYS) {
      for (const name of resourceNames) {
        const published = await getCatalogSearchResourceResponse(locate, version, `${name}.${manifestOf(version)}.json`);
        const deployed = await getCatalogSearchResourceResponse(deploymentLocator, version, `${name}.${compiledToken(version)}.json`);
        expect(published.status).toBe(200);
        expect(Object.fromEntries(published.headers)).toEqual(Object.fromEntries(deployed.headers));
        expect(Buffer.from(await published.arrayBuffer()).equals(Buffer.from(await deployed.arrayBuffer()))).toBe(true);
      }
    }
  }, 120_000);

  it('hands pages a session of the current Dataset whose search revision is the compiled one', async () => {
    const reader = createWikiDatasetReader({ store: memory });
    for (const version of REGISTERED_VERSION_KEYS) {
      await expect(loadDatasetSearchSession(reader, version)).resolves.toEqual({
        sourceVersion: version,
        searchRevision: catalogSearchRevisions[version],
        token: manifestOf(version),
      });
    }
  });

  it('answers a gone manifest with 410 and another version\'s manifest with 404, uncached', async () => {
    const locate = createDatasetSearchResourceLocator(createWikiDatasetReader({ store: memory }));
    const gone = 'e'.repeat(64);
    for (const [version, token, status] of [
      ['v53', gone, 410],
      ['v53', manifestOf('v54'), 404],
      ['v53', compiledToken('v53'), 410],
    ] as const) {
      const response = await getCatalogSearchResourceResponse(locate, version, `lore.orama.${token}.json`, new Request(
        'https://wiki.test/search',
        { headers: { 'If-None-Match': '*' } },
      ));
      expect(response.status).toBe(status);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(response.headers.has('ETag')).toBe(false);
    }
    // A URL-named manifest is read with the short miss cache.
    expect(memory.requestedReads).toContain(wikiDatasetKeys.dataset(gone));
  });

  it('answers validators from the pinned search manifest without reading the artifact', async () => {
    const reader = createWikiDatasetReader({ store: memory });
    const locate = createDatasetSearchResourceLocator(reader);
    const { manifest } = await generatedCatalogSearchAssets.loadManifest('v53');
    const etag = `"${manifest.data.scopes.lore.artifacts.orama.sha256}"`;
    const artifactKeys = new Set(produced.flatMap(({ resources }) => resources)
      .filter(({ key }) => key.startsWith('wiki:search:'))
      .map(({ key }) => key));
    memory.reads.length = 0;

    const response = await getCatalogSearchResourceResponse(locate, 'v53', `lore.orama.${manifestOf('v53')}.json`, new Request(
      'https://wiki.test/search',
      { headers: { 'If-None-Match': `W/${etag}` } },
    ));
    expect(response.status).toBe(304);
    expect(response.headers.get('ETag')).toBe(etag);
    expect(memory.reads.some((key) => artifactKeys.has(key))).toBe(false);

    const mismatch = await getCatalogSearchResourceResponse(locate, 'v53', `lore.orama.${manifestOf('v53')}.json`, new Request(
      'https://wiki.test/search',
      { headers: { 'If-Match': '"other"' } },
    ));
    expect(mismatch.status).toBe(412);
  });

  it('keeps serving a pinned manifest after the pointer moves on', async () => {
    memory.publish([]);
    const locate = createDatasetSearchResourceLocator(createWikiDatasetReader({ store: memory }));
    const response = await getCatalogSearchResourceResponse(locate, 'v55', `characters.orama.${manifestOf('v55')}.json`);
    expect(response.status).toBe(200);
  });

  it('fails a missing or unusable published artifact with the retryable error', async () => {
    const manifest = wikiDatasetManifestCodec.decodeJson(memory.values.get(wikiDatasetKeys.dataset(manifestOf('v53')))!).data;
    const lore = manifest.search.find(({ scope, kind }) => scope === 'lore' && kind === 'orama')!;
    const characters = manifest.search.find(({ scope, kind }) => scope === 'characters' && kind === 'documents')!;
    memory.values.delete(wikiDatasetKeys.search(lore.resource, 'lore'));
    memory.values.set(wikiDatasetKeys.search(characters.resource, 'characters'), '{"tampered":true}');
    const locate = createDatasetSearchResourceLocator(createWikiDatasetReader({ store: memory }));

    // The Worker entry answers this error with the uncached, retryable 503.
    for (const [resource, key] of [
      ['lore.orama', wikiDatasetKeys.search(lore.resource, 'lore')],
      ['characters.legacy', wikiDatasetKeys.dataset(manifestOf('v53'))],
    ] as const) {
      const read = getCatalogSearchResourceResponse(locate, 'v53', `${resource}.${manifestOf('v53')}.json`);
      await expect(read).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
      await expect(read).rejects.toMatchObject({ key });
    }
  });

  it('rejects a search manifest that does not verify against its own descriptor', async () => {
    const manifestKey = wikiDatasetKeys.dataset(manifestOf('v53'));
    const manifest = wikiDatasetManifestCodec.decodeJson(memory.values.get(manifestKey)!).data;
    const reference = manifest.resources.find(({ name }) => name === 'search-manifest')!;
    const resourceKey = wikiDatasetKeys.resource(reference.resource);
    const tampered = JSON.parse(memory.values.get(resourceKey)!) as { data: { searchRevision: string } };
    tampered.data.searchRevision = `sha256:${'0'.repeat(64)}`;
    memory.values.set(resourceKey, JSON.stringify(tampered));

    await expect(loadDatasetSearchSession(createWikiDatasetReader({ store: memory }), 'v53'))
      .rejects.toBeInstanceOf(WikiDatasetUnavailableError);
  });

  it('searches the current Dataset on the server with the revision it publishes', async () => {
    const assets = createCurrentDatasetSearchAssets(createWikiDatasetReader({ store: memory }));
    await expect(assets.loadSearchRevision('v53')).resolves.toBe(catalogSearchRevisions.v53);
    const index = await generatedCatalogSource.loadDatasetIndex('v53');
    const provider = await getServerCatalogSearchProvider(
      assets,
      { sourceVersion: 'v53', scope: 'characters' },
      index.characters.map(({ id }) => `character:${id}`),
    );
    await expect(provider.search('林若悠', new AbortController().signal)).resolves.toMatchObject({
      status: 'success',
      provider: 'orama',
      hits: expect.arrayContaining([expect.objectContaining({ key: 'character:2' })]),
    });
  });
});

describe('Workshop search resources', () => {
  const template: WorkshopDatasetFixture = {
    packageId: TEMPLATE_PACKAGE_ID,
    title: 'Template Characters',
    documents: [
      workshopCharacter({ index: 1, title: '魏无羡', aliases: ['夷陵老祖'], summary: '擅长吹笛。', facets: { realm: '金丹' } }),
      workshopLore({ index: 3, title: '乱葬岗', category: '地理', summary: '怨气聚集之地。' }),
    ],
  };
  const sky: WorkshopDatasetFixture = {
    packageId: MOD_PACKAGE_ID,
    title: 'Sky City',
    documents: [workshopCharacter({ index: 2, title: '江澄', summary: '云梦江氏宗主。', extras: { 灵根: '水' } })],
  };
  let search: WorkshopSearch;

  beforeAll(async () => {
    search = await buildFixtureWorkshopSearch([template, sky]);
  });

  /** Publishes both packages, with the Workshop search unless `searched` is false; returns the catalog revision. */
  function publish(searched = true) {
    return publishWorkshopDatasets(memory, [template, sky], {
      builtin: listProducedWikiDatasets(produced),
      ...(searched ? { search } : {}),
    });
  }

  function reader() {
    return createWikiDatasetReader({ store: memory });
  }

  it('hands a list the session of the catalog\'s verified search manifest, or none without search', async () => {
    const token = publish();
    await expect(loadCatalogWorkshopSearchSession(reader())).resolves.toEqual({
      sourceVersion: WORKSHOP_SEARCH_SOURCE,
      searchRevision: search.searchRevision,
      token,
    });
    publish(false);
    await expect(loadCatalogWorkshopSearchSession(reader())).resolves.toBeNull();
  });

  it('serves the published bytes as immutable resources named by the catalog revision', async () => {
    const token = publish();
    // A later catalog does not change what the token names.
    publish(false);
    const locate = createWorkshopSearchResourceLocator(reader());
    const expected = new Map([
      ['manifest', search.manifest],
      ...search.artifacts.map(({ scope, kind, bytes }) => [
        `${scope}.${kind === 'documents' ? 'legacy' : 'orama'}`,
        bytes,
      ] as const),
    ]);
    expect([...expected.keys()]).toHaveLength(1 + WIKI_ENTRY_SEARCH_SCOPES.length * 2);
    for (const [name, bytes] of expected) {
      const response = await getSearchResourceResponse(locate, WIKI_ENTRY_SEARCH_SCOPES, `${name}.${token}.json`);
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable, no-transform');
      expect(await response.text()).toBe(bytes);
    }
  });

  it('answers a gone token 410 and an unsearched catalog or foreign-scope resource 404, uncached', async () => {
    const token = publish();
    const unsearchedToken = publish(false);
    const locate = createWorkshopSearchResourceLocator(reader());
    for (const [resource, status] of [
      [`manifest.${'e'.repeat(64)}.json`, 410],
      [`manifest.${manifestOf('v53')}.json`, 410],
      [`characters.orama.${unsearchedToken}.json`, 404],
      [`manifest.${unsearchedToken}.json`, 404],
      [`fortunes.orama.${token}.json`, 404],
    ] as const) {
      const response = await getSearchResourceResponse(locate, WIKI_ENTRY_SEARCH_SCOPES, resource);
      expect(response.status).toBe(status);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    // A catalog token does not name a builtin version's resources either.
    const builtin = await getCatalogSearchResourceResponse(
      createDatasetSearchResourceLocator(reader()),
      'v53',
      `manifest.${token}.json`,
    );
    expect(builtin.status).toBe(410);
  });

  it('fails with the retryable reader error when a published search resource is unusable', async () => {
    const token = publish();
    const artifact = search.artifacts[0]!;
    memory.values.set(wikiDatasetKeys.search(artifact.revision, artifact.scope), '{"broken":true}');
    const locate = createWorkshopSearchResourceLocator(reader());
    const kind = artifact.kind === 'documents' ? 'legacy' : 'orama';
    await expect(getSearchResourceResponse(locate, WIKI_ENTRY_SEARCH_SCOPES, `${artifact.scope}.${kind}.${token}.json`))
      .rejects.toMatchObject({ name: 'WikiDatasetUnavailableError', key: wikiDatasetKeys.catalog(token) });
  });

  it('searches titles, aliases, facets, extras, summaries and pinyin across packages through the browser provider and its route', async () => {
    publish();
    const session = (await loadCatalogWorkshopSearchSession(reader()))!;
    const locate = createWorkshopSearchResourceLocator(reader());
    const requested: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const { pathname } = new URL(String(input), 'https://wiki.test');
      requested.push(pathname);
      const [prefix, resource] = [pathname.slice(0, pathname.lastIndexOf('/')), pathname.split('/').at(-1)];
      expect(prefix).toBe('/api/v1/workshop-search');
      return getSearchResourceResponse(locate, WIKI_ENTRY_SEARCH_SCOPES, resource);
    }));
    const identity = { sourceVersion: session.sourceVersion, scope: 'characters' } as const;
    const keys = [`character:${template.documents[0]!.id}`, `character:${sky.documents[0]!.id}`];
    try {
      const provider = getWikiCatalogSearchProvider(identity, session, keys);
      const hits = async (query: string) => {
        const outcome = await provider.search(query, new AbortController().signal);
        if (outcome.status !== 'success') throw new Error(`Search failed: ${outcome.reason}`);
        return outcome.hits.map(({ key }) => key);
      };
      for (const query of ['魏无羡', '夷陵老祖', '金丹', '吹笛', 'weiwuxian']) {
        expect(await hits(query)).toEqual([keys[0]]);
      }
      expect(await hits('江氏')).toEqual([keys[1]]);
      expect(await hits('水')).toEqual([keys[1]]);
      expect(requested.every((path) => path.endsWith(`.${session.token}.json`))).toBe(true);
    } finally {
      resetWikiCatalogSearchProvider(identity, session);
    }
  });
});
