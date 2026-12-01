// @vitest-environment node

import { createHash, webcrypto } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { CATALOG_SEARCH_SCOPES, WIKI_ENTRY_SEARCH_SCOPES } from '@daoyuan/content/search';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { wikiCatalogCodec, wikiDatasetKeys, wikiDatasetManifestCodec } from '@daoyuan/content/wiki-dataset';
import { WORKSHOP_SEARCH_SOURCE, isWorkshopSearchShard } from '@daoyuan/content/workshop-search';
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
  let search: Awaited<ReturnType<typeof buildFixtureWorkshopSearch>>;
  type Artifact = (typeof search.artifacts)[number];

  beforeAll(async () => {
    search = await buildFixtureWorkshopSearch([template, sky]);
  });

  /** Publishes the packages, with the Workshop search unless `searched` is false; returns the catalog revision. */
  function publish(searched = true, datasets: readonly WorkshopDatasetFixture[] = [template, sky]) {
    return publishWorkshopDatasets(memory, datasets, {
      builtin: listProducedWikiDatasets(produced),
      ...(searched ? { search } : {}),
    });
  }

  function reader() {
    return createWikiDatasetReader({ store: memory });
  }

  /** The search manifest revision, from an independent SHA-256 of the published bytes. */
  function manifestRevision() {
    return createHash('sha256').update(search.manifest).digest('hex');
  }

  it('hands a list the session of the catalog\'s verified search manifest, or none without search', async () => {
    publish();
    await expect(loadCatalogWorkshopSearchSession(reader(), 'characters')).resolves.toEqual({
      sourceVersion: WORKSHOP_SEARCH_SOURCE,
      searchRevision: search.searchRevision,
      token: manifestRevision(),
    });
    publish(false);
    await expect(loadCatalogWorkshopSearchSession(reader(), 'characters')).resolves.toBeNull();
  });

  it('keeps one session token across catalogs that publish the same search', async () => {
    const before = publish();
    const { token } = (await loadCatalogWorkshopSearchSession(reader(), 'characters'))!;
    const [character, ...rest] = template.documents;
    const after = publish(true, [{ ...template, documents: [{ ...character!, body: 'A revised body.' }, ...rest] }, sky]);
    expect(after).not.toBe(before);

    await expect(loadCatalogWorkshopSearchSession(reader(), 'characters')).resolves.toMatchObject({ token });
  });

  it('serves the published bytes as immutable resources named by the search manifest revision', async () => {
    const catalog = publish();
    // Neither a later catalog nor the publishing catalog's retention changes what the token names.
    publish(false);
    memory.values.delete(wikiDatasetKeys.catalog(catalog));
    const locate = createWorkshopSearchResourceLocator(reader());
    const expected = new Map([
      ['manifest', search.manifest],
      ...search.written.map(({ scope, kind, bytes }) => [
        `${scope}.${kind === 'documents' ? 'legacy' : 'orama'}`,
        bytes,
      ] as const),
    ]);
    expect([...expected.keys()]).toHaveLength(1 + WIKI_ENTRY_SEARCH_SCOPES.length * 2);
    for (const [name, bytes] of expected) {
      const response = await getSearchResourceResponse(locate, isWorkshopSearchShard, `${name}.${manifestRevision()}.json`);
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable, no-transform');
      expect(await response.text()).toBe(bytes);
    }
  });

  it('answers a gone token 410 and a token of another resource or a foreign-scope resource 404, uncached', async () => {
    const catalog = publish();
    const token = manifestRevision();
    const { data } = wikiCatalogCodec.decodeJson(memory.values.get(wikiDatasetKeys.catalog(catalog))!);
    const builtin = wikiDatasetManifestCodec.decodeJson(memory.values.get(wikiDatasetKeys.dataset(manifestOf('v53')))!).data;
    const builtinSearch = builtin.resources.find(({ name }) => name === 'search-manifest')!.resource;
    const locate = createWorkshopSearchResourceLocator(reader());
    for (const [resource, status, request] of [
      [`manifest.${'e'.repeat(64)}.json`, 410],
      [`manifest.${catalog}.json`, 410],
      [`manifest.${manifestOf('v53')}.json`, 410],
      [`manifest.${data.workshopLore!}.json`, 404],
      [`manifest.${builtinSearch}.json`, 404],
      [`fortunes.orama.${token}.json`, 404],
      [`characters-00.orama.${token}.json`, 404],
      [`characters-00.orama.${token}.json`, 404, new Request('https://wiki.test/search', { headers: { 'If-None-Match': '*' } })],
    ] as const) {
      const response = await getSearchResourceResponse(locate, isWorkshopSearchShard, resource, request);
      expect(response.status).toBe(status);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    // A Workshop token does not name a builtin version's resources either.
    const builtinResponse = await getCatalogSearchResourceResponse(
      createDatasetSearchResourceLocator(reader()),
      'v53',
      `manifest.${token}.json`,
    );
    expect(builtinResponse.status).toBe(410);
  });

  it('answers a manifest that retention deleted after serving it with 410, read with the short miss cache', async () => {
    publish();
    const locate = createWorkshopSearchResourceLocator(reader());
    const name = `manifest.${manifestRevision()}.json`;
    expect((await getSearchResourceResponse(locate, isWorkshopSearchShard, name)).status).toBe(200);
    memory.values.delete(wikiDatasetKeys.resource(manifestRevision()));

    const start = memory.requestedReads.length;
    const response = await getSearchResourceResponse(locate, isWorkshopSearchShard, name);
    expect(response.status).toBe(410);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(memory.requestedReads.slice(start)).toEqual([wikiDatasetKeys.resource(manifestRevision())]);
  });

  it('fails a page\'s session with the retryable reader error when the catalog\'s manifest bytes do not hash to their revision', async () => {
    publish();
    const reissued = JSON.parse(search.manifest) as { data: { generatedAt: string } };
    reissued.data.generatedAt = '2000-01-01T00:00:00.000Z';
    memory.values.set(wikiDatasetKeys.resource(manifestRevision()), JSON.stringify(reissued));

    await expect(loadCatalogWorkshopSearchSession(reader(), 'characters'))
      .rejects.toMatchObject({ name: 'WikiDatasetUnavailableError', key: wikiDatasetKeys.resource(manifestRevision()) });
  });

  it.each([
    {
      unusable: 'a tampered artifact',
      tamper: ({ revision, scope }: Artifact) => memory.values.set(wikiDatasetKeys.search(revision, scope), '{"broken":true}'),
      key: () => wikiDatasetKeys.resource(manifestRevision()),
    },
    {
      unusable: 'a missing artifact',
      tamper: ({ revision, scope }: Artifact) => memory.values.delete(wikiDatasetKeys.search(revision, scope)),
      key: ({ revision, scope }: Artifact) => wikiDatasetKeys.search(revision, scope),
    },
    {
      unusable: 'manifest bytes that do not hash to their revision',
      tamper: () => {
        const reissued = JSON.parse(search.manifest) as { data: { generatedAt: string } };
        reissued.data.generatedAt = '2000-01-01T00:00:00.000Z';
        memory.values.set(wikiDatasetKeys.resource(manifestRevision()), JSON.stringify(reissued));
      },
      key: () => wikiDatasetKeys.resource(manifestRevision()),
    },
  ])('fails with the retryable reader error for $unusable', async ({ tamper, key }) => {
    publish();
    const artifact = search.artifacts[0]!;
    tamper(artifact);
    const locate = createWorkshopSearchResourceLocator(reader());
    const kind = artifact.kind === 'documents' ? 'legacy' : 'orama';
    await expect(getSearchResourceResponse(locate, isWorkshopSearchShard, `${artifact.scope}.${kind}.${manifestRevision()}.json`))
      .rejects.toMatchObject({ name: 'WikiDatasetUnavailableError', key: key(artifact) });
  });

  it.each([
    {
      scope: 'characters', kind: 'character',
      matches: [
        ['魏无羡', 0], ['夷陵老祖', 0], ['金丹', 0], ['吹笛', 0], ['weiwuxian', 0],
        ['江氏', 1], ['水', 1],
      ],
    },
    { scope: 'lore', kind: 'lore', matches: [['地理', 0], ['怨气', 0], ['江氏', null]] },
  ] as const)('searches the published $scope fields through the browser and pinned Wiki resources', async ({ scope, kind, matches }) => {
    publish();
    const session = (await loadCatalogWorkshopSearchSession(reader(), scope))!;
    const locate = createWorkshopSearchResourceLocator(reader());
    const paths: string[] = [];
    vi.stubGlobal('fetch', async (input: string) => {
      const { pathname } = new URL(input, 'https://wiki.test');
      paths.push(pathname);
      return getSearchResourceResponse(locate, isWorkshopSearchShard, pathname.split('/').at(-1));
    });
    const identity = { sourceVersion: session.sourceVersion, scope };
    const keys = [...template.documents, ...sky.documents].filter((doc) => doc.kind === kind).map((doc) => `${kind}:${doc.id}`);
    try {
      const provider = getWikiCatalogSearchProvider(identity, session, keys);
      for (const [query, index] of matches) {
        const result = await provider.search(query, new AbortController().signal);
        expect(result.status === 'success' && result.hits.map(({ key }) => key)).toEqual(index === null ? [] : [keys[index]]);
      }
      for (const path of paths) {
        expect(path.startsWith('/api/v1/workshop-search/')).toBe(true);
        expect(path.endsWith(`.${session.token}.json`)).toBe(true);
      }
    } finally {
      resetWikiCatalogSearchProvider(identity, session);
    }
  });
});
