// @vitest-environment node

import { messages as workshopCopy } from '@/features/workshop-dataset/messages';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { rankCatalogSearchItems } from '@daoyuan/search/ranking';
import { TestNotificationProvider } from '@daoyuan/notifications/testing/notification-owner';

import { getWikiCatalogSearchProvider, resetWikiCatalogSearchProvider } from '@/shared/search/search-provider';
import type { CatalogSearchSession } from '@/shared/search/search-session';
import { workshopPackagePagePath } from '@daoyuan/content/workshop-identity';
import { wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
import { WikiDatasetUnavailableError } from '@daoyuan/data/dataset-reader';
import { createMemoryWikiDatasetStore, type MemoryWikiDatasetStore } from '@daoyuan/data/testing/wiki-dataset-store';
import {
  buildFixtureWorkshopSearch,
  MOD_PACKAGE_ID,
  publishWorkshopDatasets,
  TEMPLATE_PACKAGE_ID,
  workshopCharacter,
  workshopEntryUuid,
  workshopImage,
  workshopLore,
  type WorkshopDatasetFixture,
} from '@/shared/testing/workshop-datasets';

// The Wiki reads published Datasets; this file's namespace is in memory.
const harness = vi.hoisted(() => ({ store: null as MemoryWikiDatasetStore | null }));
vi.mock('#wiki/provider/wiki-datasets', () => ({
  createWikiDatasetReadStore: () => ({
    getPointer: () => harness.store!.getPointer(),
    getReferenced: (key: string) => harness.store!.getReferenced(key),
    getRequested: (key: string) => harness.store!.getRequested(key),
  }),
}));
// An async component the synchronous renderer cannot resolve; PageSources.test.tsx covers it.
vi.mock('./composition/PageSources', () => ({ PageSources: () => null }));
const cacheLife = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ cacheLife }));
vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    notFound: () => {
      throw new Error('NEXT_NOT_FOUND');
    },
    redirect: (path: string) => {
      throw new Error(`NEXT_REDIRECT:${path}`);
    },
  });
});

import { GET as getDirectCharacter } from './md/vws/characters/[entryId]/route';
import { GET as getDirectLore } from './md/vws/lore/[entryId]/route';
import { GET as getWorkshopDirectory } from './md/vws/route';
import { GET as getMarkdownSitemap } from './sitemap.md/route';
import sitemap from './sitemap';
import WorkshopGalleryPage, { generateMetadata as galleryMetadata } from './[locale]/(route-modal)/vws/characters/page';
import { generateMetadata as loreListMetadata } from './[locale]/vws/lore/page';
import { GET as getWorkshopSearchResource } from './api/v1/workshop-search/[resource]/route';
import { GET as getWorkshopEntryEdition } from './api/v1/workshop-entries/[kind]/[entryId]/releases/[version]/route';
import { GET as getWorkshopLoreDirectory } from './api/v1/workshop-lore/directory/route';
import { generateMetadata as characterMetadata } from './[locale]/vws/characters/[entryId]/page';
import { WorkshopEntryRoute } from './composition/workshop-entry-route';
import { WorkshopHome } from './composition/WorkshopHome';
import { WorkshopLoreRoute } from './composition/lore/WorkshopLoreRoute';
import { WorkshopGallery } from './composition/WorkshopGallery';

function WorkshopLorePage({ params }: { params: Promise<{ locale: string; entryId: string }> }) {
  return WorkshopEntryRoute({ params, kind: 'lore' });
}

const SITE = 'https://dao.example.com';
const NEVER_STORED = { stale: 0, revalidate: 0, expire: 0 };

const lin = workshopCharacter({
  index: 1,
  title: 'Lin',
  summary: 'A swordswoman of the sky city.',
  body: 'Lin **guards** the gate.',
  images: [workshopImage('nai', 1)],
  facets: { realm: 'Golden Core' },
});
const sect = workshopLore({ index: 2, title: 'Sky Sect', category: 'Places / Factions', body: 'The sect.' });
const template: WorkshopDatasetFixture = {
  packageId: TEMPLATE_PACKAGE_ID,
  title: 'Template Characters',
  documents: [lin, sect],
};

function entryParams(index: number) {
  return { params: Promise.resolve({ entryId: workshopEntryUuid(index) }) };
}

beforeEach(() => {
  cacheLife.mockReset();
  vi.unstubAllEnvs();
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', SITE);
  harness.store = createMemoryWikiDatasetStore();
  publishWorkshopDatasets(harness.store, [template]);
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe('Workshop entry Markdown routes', () => {
  it('serve direct character Markdown with provenance and a canonical Link', async () => {
    const response = await getDirectCharacter(new Request(`${SITE}/md/vws/characters/${workshopEntryUuid(1)}`), entryParams(1));
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/markdown; charset=utf-8');
    expect(response.headers.get('link')).toBe(`<${SITE}/vws/characters/${workshopEntryUuid(1)}>; rel="canonical"`);
    expect(body).toContain('# Lin');
    expect(body).toContain('source: "workshop"');
    expect(body).toContain('Workshop package Template Characters (`dlc:daoyuan.template_character`), release 1.2.0');
    expect(body).toContain('A swordswoman of the sky city.');
    expect(body).toContain('Lin **guards** the gate.');
  });

  it('serve direct Lore Markdown under its category', async () => {
    const response = await getDirectLore(new Request(`${SITE}/md/vws/lore/${workshopEntryUuid(2)}`), entryParams(2));
    const body = await response.text();

    expect(response.headers.get('link')).toBe(`<${SITE}/vws/lore/${workshopEntryUuid(2)}>; rel="canonical"`);
    expect(body).toContain('category: "Places / Factions"');
    expect(body).toContain('## Entry\n\nThe sect.');
  });

  it('answer an entry of the other kind, a removed entry and agent-friendly output turned off with 404', async () => {
    await expect(getDirectLore(new Request(SITE), entryParams(1))).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(getDirectCharacter(new Request(SITE), entryParams(2))).rejects.toThrow('NEXT_NOT_FOUND');

    publishWorkshopDatasets(harness.store!, [{ ...template, documents: [sect] }]);
    await expect(getDirectCharacter(new Request(SITE), entryParams(1))).rejects.toThrow('NEXT_NOT_FOUND');

    vi.stubEnv('DAOYUAN_ENABLE_AGENT_FRIENDLY', 'false');
    await expect(getDirectLore(new Request(SITE), entryParams(2))).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('keep a segment that is no entry UUID out of the response cache', async () => {
    await expect(getDirectCharacter(new Request(SITE), { params: Promise.resolve({ entryId: 'Lin' }) }))
      .rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).toHaveBeenCalledWith(NEVER_STORED);
  });

  it('fail with the retryable reader error when referenced bytes are unusable', async () => {
    harness.store!.pointer = null;
    await expect(getDirectCharacter(new Request(SITE), entryParams(1))).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
  });
});

describe('Workshop directories', () => {
  it('keep packages with overlapping names apart, and drop a hidden package from every one of them', async () => {
    const shen = workshopCharacter({ index: 3, title: 'Lin' });
    const twin: WorkshopDatasetFixture = { packageId: MOD_PACKAGE_ID, title: template.title, documents: [shen] };
    publishWorkshopDatasets(harness.store!, [template, twin]);
    const read = async () => {
      const home = await getWorkshopDirectory(new Request(`${SITE}/md/vws`), { params: Promise.resolve({}) });
      return [
        await home.text(),
        await (await getMarkdownSitemap()).text(),
        renderToStaticMarkup(createElement(TestNotificationProvider, null, await WorkshopHome(listParams))),
        (await sitemap()).map(({ url }) => url).join('\n'),
      ];
    };

    for (const text of await read()) {
      expect(text).toContain(`/vws/characters/${workshopEntryUuid(1)}`);
      expect(text).toContain(`/vws/characters/${workshopEntryUuid(3)}`);
    }
    const [markdown, , html] = await read();
    for (const packageId of [TEMPLATE_PACKAGE_ID, MOD_PACKAGE_ID]) {
      expect(markdown).toContain(`<a id="${packageId}"></a>`);
      expect(html).toContain(`<section id="${packageId}"`);
      expect(html).toContain(`href="${workshopPackagePagePath(packageId)}"`);
    }

    publishWorkshopDatasets(harness.store!, [template]);
    for (const text of await read()) {
      expect(text).toContain(`/vws/characters/${workshopEntryUuid(1)}`);
      expect(text).not.toContain(workshopEntryUuid(3));
    }
  });
});

describe('Workshop sitemaps', () => {
  it('list the Workshop lists and every entry, and no package page', async () => {
    const urls = (await sitemap()).map(({ url }) => url);

    expect(urls).toEqual(expect.arrayContaining([
      `${SITE}/vws`,
      `${SITE}/vws/characters`,
      `${SITE}/vws/lore`,
      `${SITE}/vws/characters/${workshopEntryUuid(1)}`,
      `${SITE}/vws/lore/${workshopEntryUuid(2)}`,
    ]));
    expect(urls.some((url) => new URL(url).pathname.startsWith('/packages'))).toBe(false);
    // This catalog lists no builtin Dataset.
    expect(urls.some((url) => /\/v\d+(?:\/|$)/u.test(url))).toBe(false);
  });

  it('omit the list of a kind the catalog publishes no entry of, and every unpublished entry', async () => {
    publishWorkshopDatasets(harness.store!, [{ ...template, documents: [lin] }]);
    const urls = (await sitemap()).map(({ url }) => url);

    expect(urls).toContain(`${SITE}/vws/characters`);
    expect(urls).not.toContain(`${SITE}/vws/lore`);
    expect(urls).not.toContain(`${SITE}/vws/lore/${workshopEntryUuid(2)}`);
  });

  it('list Workshop entries by package in the Markdown sitemap', async () => {
    const body = await (await getMarkdownSitemap()).text();

    expect(body).toContain('## Workshop characters');
    expect(body).toContain('### Template Characters');
    expect(body).toContain(`- [Lin](${SITE}/vws/characters/${workshopEntryUuid(1)}): [Markdown](${SITE}/md/vws/characters/${workshopEntryUuid(1)})`);
    expect(body).toContain(`${SITE}/vws/lore?package=${encodeURIComponent(TEMPLATE_PACKAGE_ID)}`);
    expect(body).toContain(`#### Places / Factions\n\n- [Sky Sect](${SITE}/vws/lore/${workshopEntryUuid(2)}): `);
    expect(body).not.toContain('/packages/');
  });
});

/** The Lore list the Workshop Lore page hands its client, and the search session around it, as its server render pins them. */
async function renderedLoreList() {
  const frame = await WorkshopLoreRoute(listParams) as {
    props: { children: [{ props: { session: unknown; children: { props: { source: unknown; groups: unknown } } } }, unknown] };
  };
  const provider = frame.props.children[0].props;
  return {
    session: provider.session as CatalogSearchSession | null,
    list: provider.children.props,
  };
}

const listParams = { params: Promise.resolve({ locale: 'en' }) };

/** The gallery data and search session the Workshop gallery's server render hands its client. */
async function renderedGallery() {
  const provider = await WorkshopGallery({}) as {
    props: { session: CatalogSearchSession | null; children: { props: { initialData: unknown } } };
  };
  return { session: provider.props.session, data: provider.props.children.props.initialData };
}

describe('Workshop gallery page', () => {
  it('hands the gallery every Workshop character across packages, in the builtin record\'s terms', async () => {
    const mayor = workshopCharacter({ index: 5, title: 'Mayor', summary: 'The mayor.', facets: { gender: '男' } });
    publishWorkshopDatasets(harness.store!, [template, { packageId: MOD_PACKAGE_ID, title: 'Sky City', documents: [mayor] }]);

    await expect(WorkshopGalleryPage(listParams)).resolves.toBeTruthy();
    const { data } = await renderedGallery();
    expect(data).toMatchObject({
      source: { kind: 'workshop' },
      packages: [
        { packageId: TEMPLATE_PACKAGE_ID, title: 'Template Characters' },
        { packageId: MOD_PACKAGE_ID, title: 'Sky City' },
      ],
      characters: [
        {
          entryId: lin.id,
          packageId: TEMPLATE_PACKAGE_ID,
          name: 'Lin',
          cardSummary: 'A swordswoman of the sky city.',
          realm: 'Golden Core',
          realmTier: '未知',
          portrait: { url: lin.images[0]!.url },
        },
        { entryId: mayor.id, packageId: MOD_PACKAGE_ID, name: 'Mayor', cardSummary: 'The mayor.', gender: '男', world: '未知' },
      ],
    });
  });

  it('render an empty gallery, stored, for a catalog without Workshop characters', async () => {
    publishWorkshopDatasets(harness.store!, []);

    await expect(renderedGallery()).resolves.toMatchObject({
      session: null,
      data: { packages: [], characters: [] },
    });
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it('fail the gallery above its loading boundary with the retryable reader error when its index is unusable', async () => {
    // An index revision no earlier read has kept in the isolate's memo.
    const store = createMemoryWikiDatasetStore();
    publishWorkshopDatasets(store, [{ ...template, title: 'Renamed Characters' }]);
    for (const [key, value] of store.values) harness.store!.values.set(key, value);
    harness.store!.pointer = store.pointer;
    const index = [...store.values].find(([key, value]) => (
      key.startsWith(wikiDatasetKeys.resource('')) && value.includes('"characters"')
    ));
    harness.store!.values.delete(index![0]);
    await expect(WorkshopGalleryPage(listParams)).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
    await expect(WorkshopGallery({})).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
  });
});

describe('Workshop list pages', () => {
  it('list every entry of their kind across packages with the package titles', async () => {
    const lore = await renderedLoreList();
    expect(lore.list).toEqual({
      source: { kind: 'workshop', packages: [{ packageId: TEMPLATE_PACKAGE_ID, title: 'Template Characters' }] },
      groups: [{
        category: 'Places / Factions',
        count: 1,
        entries: [{ id: sect.id, packageId: TEMPLATE_PACKAGE_ID, category: 'Places / Factions', title: 'Sky Sect', keys: sect.aliases }],
      }],
    });
  });

  it('render an empty list, stored, for a catalog without Workshop entries', async () => {
    publishWorkshopDatasets(harness.store!, []);

    await expect(renderedLoreList()).resolves.toMatchObject({
      list: { source: { kind: 'workshop', packages: [] }, groups: [] },
    });
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it('describe the lists and entries at their language addresses with a Markdown alternate', async () => {
    await expect(galleryMetadata(listParams)).resolves.toMatchObject({
      title: formatWikiTitle(workshopCopy.en.workshopCharacters),
      alternates: { canonical: '/vws/characters' },
      openGraph: { images: [{ url: '/api/og/wiki?lang=en' }] },
    });
    await expect(loreListMetadata({ params: Promise.resolve({ locale: 'zh' }) })).resolves.toMatchObject({
      title: formatWikiTitle(workshopCopy.zh.workshopLore),
      alternates: {
        canonical: '/zh/vws/lore',
        languages: { en: '/vws/lore', zh: '/zh/vws/lore', 'x-default': '/vws/lore' },
      },
    });

    const character = await characterMetadata({ params: Promise.resolve({ locale: 'zh', entryId: workshopEntryUuid(1) }) });
    expect(character).toMatchObject({
      title: formatWikiTitle('Lin', 'Template Characters'),
      description: 'A swordswoman of the sky city.',
      alternates: {
        canonical: `/zh/vws/characters/${workshopEntryUuid(1)}`,
        languages: {
          en: `/vws/characters/${workshopEntryUuid(1)}`,
          zh: `/zh/vws/characters/${workshopEntryUuid(1)}`,
          'x-default': `/vws/characters/${workshopEntryUuid(1)}`,
        },
        types: { 'text/markdown': `${SITE}/md/vws/characters/${workshopEntryUuid(1)}` },
      },
      openGraph: {
        url: `/zh/vws/characters/${workshopEntryUuid(1)}`,
        locale: 'zh_CN',
        images: [{ url: `/api/og/wiki/workshop/characters/${workshopEntryUuid(1)}?lang=zh` }],
      },
    });
    await expect(characterMetadata({ params: Promise.resolve({ locale: 'en', entryId: workshopEntryUuid(2) }) }))
      .resolves.toEqual({});
  });

  it('serve a directory toggle with the standalone Workshop lore entry', async () => {
    const page = await WorkshopLorePage({ params: Promise.resolve({ locale: 'en', entryId: workshopEntryUuid(2) }) });
    const html = renderToStaticMarkup(createElement(TestNotificationProvider, null, page));
    expect(html).toContain('aria-controls="lore-directory"');
    expect(html).toContain('id="lore-directory"');
  });

  it('hand an entry page its package\'s other entries and its neighbours, and the Workshop Lore directory to its browser', async () => {
    const su = workshopCharacter({ index: 3, title: 'Su', aliases: ['Little Su'] });
    const city = workshopLore({ index: 4, title: 'Cloud City', category: 'Places / Factions', aliases: ['The City'] });
    publishWorkshopDatasets(harness.store!, [{ ...template, documents: [lin, sect, su, city] }]);
    type Element = { type: unknown; props: Record<string, unknown> & { children?: unknown } };

    const lorePage = await WorkshopLorePage({ params: Promise.resolve({ locale: 'en', entryId: workshopEntryUuid(2) }) }) as Element;
    const [catalog] = lorePage.props.children as [Element];
    // The stored page renders no other entry of the directory, which the browser loads beside it.
    expect(catalog.props).not.toHaveProperty('groups');
    expect(catalog.props).not.toHaveProperty('source');
    const directory = await getWorkshopLoreDirectory();
    expect(await directory.json()).toEqual({
      source: { kind: 'workshop', packages: [{ packageId: TEMPLATE_PACKAGE_ID, title: 'Template Characters' }] },
      groups: [{
        category: 'Places / Factions',
        count: 2,
        entries: [
          { id: sect.id, packageId: TEMPLATE_PACKAGE_ID, category: 'Places / Factions', title: 'Sky Sect', keys: [] },
          { id: city.id, packageId: TEMPLATE_PACKAGE_ID, category: 'Places / Factions', title: 'Cloud City', keys: ['The City'] },
        ],
      }],
      searchSession: null,
    });
    expect(catalog.props).toMatchObject({
      previousEntry: null,
      nextEntry: { id: city.id, title: 'Cloud City' },
      workshop: {
        packageEntries: [
          { id: lin.id, kind: 'character', title: 'Lin', aliases: [] },
          { id: su.id, kind: 'character', title: 'Su', aliases: ['Little Su'] },
          { id: city.id, kind: 'lore', title: 'Cloud City', aliases: ['The City'], category: 'Places / Factions' },
        ],
      },
    });

    const characterPage = await WorkshopEntryRoute({
      params: Promise.resolve({ locale: 'en', entryId: workshopEntryUuid(3) }),
      kind: 'character',
    }) as Element;
    expect((characterPage.props.children as Element).props.neighbours).toEqual({
      previous: { name: 'Lin', path: `/vws/characters/${workshopEntryUuid(1)}` },
      next: null,
    });
  });

  it('answer an unknown entry with a stored 404 and a segment that is no entry UUID with one never stored', async () => {
    // A character is no Lore entry.
    await expect(WorkshopLorePage({ params: Promise.resolve({ locale: 'en', entryId: workshopEntryUuid(1) }) }))
      .rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).not.toHaveBeenCalled();
    await expect(WorkshopLorePage({ params: Promise.resolve({ locale: 'en', entryId: 'not-an-entry' }) }))
      .rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).toHaveBeenLastCalledWith(NEVER_STORED);
  });
});

describe('Workshop entry editions', () => {
  function edition(kind: string, index: number, version: string) {
    return getWorkshopEntryEdition(
      new Request(SITE),
      { params: Promise.resolve({ kind, entryId: workshopEntryUuid(index), version }) },
    );
  }

  it('answer an entry as an earlier release had it, with the releases its page offers', async () => {
    const earlier = workshopCharacter({ index: 1, title: 'Lin', body: 'Lin of 1.1.0.', version: '1.1.0' });
    publishWorkshopDatasets(harness.store!, [{ ...template, editions: [earlier] }]);

    const page = await WorkshopEntryRoute({ params: Promise.resolve({ locale: 'en', entryId: workshopEntryUuid(1) }), kind: 'character' });
    expect(JSON.stringify(page)).toContain('"releases":["1.2.0","1.1.0"]');

    const response = await edition('character', 1, '1.1.0');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ document: earlier });
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it('answer a release without an edition with a stored 404 and a kind that is none with one never stored', async () => {
    await expect(edition('character', 1, '1.1.0')).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(edition('lore', 1, '1.1.0')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).not.toHaveBeenCalled();
    await expect(edition('fortune', 1, '1.1.0')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).toHaveBeenLastCalledWith(NEVER_STORED);
  });
});

describe('Workshop search', () => {
  it('hands both lists and the Lore directory the session of the catalog\'s search, whose token names its resources', async () => {
    const search = await buildFixtureWorkshopSearch([template]);
    publishWorkshopDatasets(harness.store!, [template], { search });

    const { session } = await renderedGallery();
    expect(session).toEqual({
      sourceVersion: 'workshop',
      searchRevision: search.searchRevision,
      token: createHash('sha256').update(search.manifest).digest('hex'),
    });
    await expect(renderedLoreList()).resolves.toMatchObject({ session });
    await expect((await getWorkshopLoreDirectory()).json()).resolves.toMatchObject({ searchSession: session });

    const response = await getWorkshopSearchResource(
      new Request(SITE),
      { params: Promise.resolve({ resource: `manifest.${session!.token}.json` }) },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable, no-transform');
    expect(await response.text()).toBe(search.manifest);
  });

  it('hands only the searchable kind a session when one document exceeds the shard budget', async () => {
    const dataset = { ...template, documents: [
      lin, workshopLore({ index: 3, title: 'Archive', category: 'Lore', summary: '文'.repeat(230_000) }),
    ] };
    const built = await buildFixtureWorkshopSearch([dataset]);
    publishWorkshopDatasets(harness.store!, [dataset], { search: built });
    await expect(renderedLoreList()).resolves.toMatchObject({ session: null });
    await expect(renderedGallery()).resolves.toMatchObject({ session: { searchRevision: built.searchRevision } });
  });

  // Exercise the browser provider through the Wiki route that serves its pinned resources.
  async function searchCharacters(keys: string[], statuses: Readonly<Record<string, number>>) {
    const session = (await renderedGallery()).session!;
    const identity = { sourceVersion: session.sourceVersion, scope: 'characters' } as const;
    const paths: string[] = [];
    vi.stubGlobal('fetch', async (input: string) => {
      const url = new URL(input, SITE);
      paths.push(url.pathname);
      const resource = url.pathname.slice('/api/v1/workshop-search/'.length);
      const status = statuses[resource.split('.').slice(0, -2).join('.')];
      if (status !== undefined) return new Response(null, { status });
      return getWorkshopSearchResource(new Request(url), { params: Promise.resolve({ resource }) });
    });
    try {
      const result = await getWikiCatalogSearchProvider(identity, session, keys)
        .search('Healer', new AbortController().signal);
      for (const path of paths) {
        expect(path).toMatch(/^\/api\/v1\/workshop-search\/(?:manifest\.|characters[.-])/u);
      }
      return result;
    } finally {
      vi.unstubAllGlobals();
      resetWikiCatalogSearchProvider(identity, session);
    }
  }

  it.each(['orama', 'substring'] as const)('keeps title matches ahead of aliases in a single %s index', async (provider) => {
    const documents = [
      workshopCharacter({ index: 1, title: 'Lin', aliases: ['Healer'] }),
      workshopCharacter({ index: 2, title: 'Sky Healer' }),
    ];
    const dataset = { ...template, documents };
    const search = await buildFixtureWorkshopSearch([dataset]);
    publishWorkshopDatasets(harness.store!, [dataset], { search });
    const keys = documents.map(({ id }) => `character:${id}`);
    const result = await searchCharacters(keys, provider === 'substring' ? { 'characters.orama': 503 } : {});
    expect(result).toMatchObject({ status: 'success', provider });
    if (result.status === 'success') {
      expect(rankCatalogSearchItems(keys, result.hits, (key) => key)).toEqual([keys[1], keys[0]]);
    }
  });

  describe('partitioned character search', () => {
    // Each entry fits alone. Any pair exceeds the document budget.
    const summary = `first${' '.repeat(330 * 1024)}last`;
    const documents = [1, 2, 3].map((index) => workshopCharacter({
      index, title: `Entry ${index}`, summary, aliases: ['Healer'],
    }));
    const dataset = { ...template, documents };
    const keys = documents.map(({ id }) => `character:${id}`);
    let search: Awaited<ReturnType<typeof buildFixtureWorkshopSearch>>;
    let shards: string[];

    beforeAll(async () => {
      search = await buildFixtureWorkshopSearch([dataset]);
      shards = search.artifacts.filter(({ scope, kind }) => scope.startsWith('characters-') && kind === 'orama')
        .map(({ scope }) => scope).sort();
      expect(shards).toHaveLength(3);
    });
    beforeEach(() => { publishWorkshopDatasets(harness.store!, [dataset], { search }); });

    it.each(['orama', 'substring'] as const)('combines all %s results in gallery order within a tier', async (provider) => {
      const result = await searchCharacters(keys, provider === 'substring' ? { [`${shards[0]}.orama`]: 503 } : {});
      expect(result).toMatchObject({ status: 'success', provider });
      if (result.status === 'success') {
        for (const order of [keys, [...keys].reverse()]) {
          expect(rankCatalogSearchItems(order, result.hits, (key) => key)).toEqual(order);
        }
        const providers = new Set(result.hits.map((hit) => hit.provider));
        expect(providers).toEqual(new Set(provider === 'orama' ? ['orama'] : ['orama', 'substring']));
      }
    });

    it.each([
      { expired: false, reason: 'provider-failed' },
      { expired: true, reason: 'stale-resource' },
    ])('reports $reason when a shard and its fallback fail', async ({ expired, reason }) => {
      const result = await searchCharacters(keys, {
        [`${shards[0]}.orama`]: 503,
        [`${shards[0]}.legacy`]: 503,
        ...(expired ? { [`${shards[2]}.orama`]: 410 } : {}),
      });
      expect(result).toMatchObject({ status: 'unavailable', reason });
    });

    it('serves only the published leaves for the partitioned kind', async () => {
      const session = (await renderedGallery()).session!;
      const response = await getWorkshopSearchResource(new Request(SITE), {
        params: Promise.resolve({ resource: `characters.orama.${session.token}.json` }),
      });
      expect(response.status).toBe(404);
    });
  });

  it('hands no session for a catalog published without Workshop search', async () => {
    publishWorkshopDatasets(harness.store!, [template]);

    await expect(renderedGallery()).resolves.toMatchObject({ session: null });
    await expect(renderedLoreList()).resolves.toMatchObject({ session: null });
  });

  it('answers a search manifest revision past retention with 410', async () => {
    const response = await getWorkshopSearchResource(
      new Request(SITE),
      { params: Promise.resolve({ resource: `manifest.${'e'.repeat(64)}.json` }) },
    );
    expect(response.status).toBe(410);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});
