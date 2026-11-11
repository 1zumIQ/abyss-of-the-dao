// @vitest-environment node

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
import { WikiDatasetUnavailableError } from '@daoyuan/data/dataset-reader';
import { createMemoryWikiDatasetStore, type MemoryWikiDatasetStore } from '@daoyuan/data/testing/wiki-dataset-store';
import {
  publishWorkshopDatasets,
  TEMPLATE_PACKAGE_ID,
  withWorkshopSearch,
  workshopCharacter,
  workshopEntryUuid,
  workshopImage,
  workshopLore,
  type WorkshopDatasetFixture,
} from '@/shared/testing/workshop-datasets';

// This file reads published Datasets: the deployment's source switch selects `kv`
// before the catalog platform loads, and its store is an in-memory namespace.
const harness = vi.hoisted(() => {
  vi.stubEnv('DAOYUAN_WIKI_DATASET_SOURCE', 'kv');
  return { store: null as MemoryWikiDatasetStore | null };
});
vi.mock('#wiki/provider/wiki-datasets', () => ({
  createWikiDatasetReadStore: () => ({
    getPointer: () => harness.store!.getPointer(),
    getReferenced: (key: string) => harness.store!.getReferenced(key),
    getRequested: (key: string) => harness.store!.getRequested(key),
  }),
}));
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

import { GET as getDirectCharacter } from './md/characters/workshop/[entryId]/route';
import { GET as getDirectLore } from './md/lore/workshop/[entryId]/route';
import { GET as getNegotiatedCharacter } from './md/negotiated/characters/workshop/[entryId]/route';
import { GET as getNegotiatedLore } from './md/negotiated/lore/workshop/[entryId]/route';
import { GET as getMarkdownSitemap } from './sitemap.md/route';
import sitemap from './sitemap';
import WorkshopPackagePage, { generateMetadata as packageMetadata } from './[locale]/(route-modal)/packages/[packageId]/page';
import WorkshopLoreCategoryPage from './[locale]/packages/[packageId]/lore/[category]/page';
import WorkshopLoreIndexPage from './[locale]/packages/[packageId]/lore/page';
import { GET as getWorkshopSearchResource } from './api/v1/packages/search/[resource]/route';
import { generateMetadata as characterMetadata } from './[locale]/characters/workshop/[entryId]/page';
import { WorkshopEntryRoute } from './composition/workshop-entry-route';

function WorkshopLorePage({ params }: { params: Promise<{ locale: string; entryId: string }> }) {
  return WorkshopEntryRoute({ params, kind: 'lore' });
}

const SITE = 'https://dao.example.com';
const NEVER_STORED = { stale: 0, revalidate: 0, expire: 0 };
const PACKAGE_PATH = `/packages/${encodeURIComponent(TEMPLATE_PACKAGE_ID)}`;

const lin = workshopCharacter({
  index: 1,
  title: 'Lin',
  summary: 'A swordswoman of the sky city.',
  body: 'Lin **guards** the gate.',
  images: [workshopImage('nai', 1)],
  facets: { Realm: 'Golden Core' },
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
  vi.stubEnv('DAOYUAN_WIKI_DATASET_SOURCE', 'kv');
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', SITE);
  harness.store = createMemoryWikiDatasetStore();
  publishWorkshopDatasets(harness.store, [template]);
});

afterAll(() => {
  vi.unstubAllEnvs();
});

describe('Workshop entry Markdown routes', () => {
  it('serve direct character Markdown with provenance and a canonical Link', async () => {
    const response = await getDirectCharacter(new Request(`${SITE}/md/characters/workshop/${workshopEntryUuid(1)}`), entryParams(1));
    const body = await response.text();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/markdown; charset=utf-8');
    expect(response.headers.get('link')).toBe(`<${SITE}/characters/workshop/${workshopEntryUuid(1)}>; rel="canonical"`);
    expect(body).toContain('# Lin');
    expect(body).toContain('source: "workshop"');
    expect(body).toContain('Workshop package Template Characters (`dlc:daoyuan.template_character`), release 1.2.0');
    expect(body).toContain('A swordswoman of the sky city.');
    expect(body).toContain('Lin **guards** the gate.');
  });

  it('serve negotiated Lore Markdown without redirecting', async () => {
    const response = await getNegotiatedLore(new Request(`${SITE}/lore/workshop/${workshopEntryUuid(2)}`), entryParams(2));
    const body = await response.text();

    expect(response.headers.get('link')).toBe(`<${SITE}/lore/workshop/${workshopEntryUuid(2)}>; rel="canonical"`);
    expect(body).toContain('category: "Places / Factions"');
    expect(body).toContain('## Entry\n\nThe sect.');
  });

  it('answer an entry of the other kind, a removed entry and agent-friendly output turned off with 404', async () => {
    await expect(getDirectLore(new Request(SITE), entryParams(1))).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(getNegotiatedCharacter(new Request(SITE), entryParams(2))).rejects.toThrow('NEXT_NOT_FOUND');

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

describe('Workshop Dataset sitemaps', () => {
  it('list the package, its Lore list and categories, and every entry', async () => {
    const urls = (await sitemap()).map(({ url }) => url);

    expect(urls).toEqual(expect.arrayContaining([
      `${SITE}${PACKAGE_PATH}`,
      `${SITE}${PACKAGE_PATH}/lore`,
      `${SITE}${PACKAGE_PATH}/lore/${encodeURIComponent('Places ~2F Factions')}`,
      `${SITE}/characters/workshop/${workshopEntryUuid(1)}`,
      `${SITE}/lore/workshop/${workshopEntryUuid(2)}`,
    ]));
    // This catalog lists no builtin Dataset.
    expect(urls.some((url) => /\/v\d+(?:\/|$)/u.test(url))).toBe(false);
  });

  it('omit the Lore list of a package without Lore and every unpublished entry', async () => {
    publishWorkshopDatasets(harness.store!, [{ ...template, documents: [lin] }]);
    const urls = (await sitemap()).map(({ url }) => url);

    expect(urls).toContain(`${SITE}${PACKAGE_PATH}`);
    expect(urls).not.toContain(`${SITE}${PACKAGE_PATH}/lore`);
    expect(urls).not.toContain(`${SITE}/lore/workshop/${workshopEntryUuid(2)}`);
  });

  it('list Workshop entries in the Markdown sitemap', async () => {
    const body = await (await getMarkdownSitemap()).text();

    expect(body).toContain('## Template Characters');
    expect(body).toContain(`- [Lin](${SITE}/characters/workshop/${workshopEntryUuid(1)})`);
    expect(body).toContain(`#### Places / Factions\n\n- [Sky Sect](${SITE}/lore/workshop/${workshopEntryUuid(2)})`);
  });
});

describe('Workshop Dataset pages', () => {
  it('describe the package and entries with canonical URLs and a Markdown alternate', async () => {
    const metadata = await packageMetadata({
      params: Promise.resolve({ locale: 'en', packageId: TEMPLATE_PACKAGE_ID }),
    });
    expect(metadata).toMatchObject({ title: 'Template Characters - Daoyuan WIKI', alternates: { canonical: PACKAGE_PATH } });

    const character = await characterMetadata({ params: Promise.resolve({ locale: 'zh', entryId: workshopEntryUuid(1) }) });
    expect(character).toMatchObject({
      title: 'Lin - Template Characters - Daoyuan WIKI',
      description: 'A swordswoman of the sky city.',
      alternates: {
        canonical: `/characters/workshop/${workshopEntryUuid(1)}`,
        types: { 'text/markdown': `${SITE}/md/characters/workshop/${workshopEntryUuid(1)}` },
      },
    });
    await expect(characterMetadata({ params: Promise.resolve({ locale: 'en', entryId: workshopEntryUuid(2) }) }))
      .resolves.toEqual({});
  });

  it('answer an unknown package, category or entry with a stored 404', async () => {
    const otherPackage = `mod:pub_v1_${'0'.repeat(32)}.other`;
    await expect(WorkshopPackagePage({ params: Promise.resolve({ locale: 'en', packageId: otherPackage }) }))
      .rejects.toThrow('NEXT_NOT_FOUND');
    await expect(WorkshopLoreCategoryPage({
      params: Promise.resolve({ locale: 'en', packageId: TEMPLATE_PACKAGE_ID, category: 'Places' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
    // A character is no Lore entry.
    await expect(WorkshopLorePage({ params: Promise.resolve({ locale: 'en', entryId: workshopEntryUuid(1) }) }))
      .rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).not.toHaveBeenCalled();
  });

  it('keep segments that cannot name a package or entry out of the response cache', async () => {
    await expect(WorkshopPackagePage({ params: Promise.resolve({ locale: 'en', packageId: 'v55' }) }))
      .rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).toHaveBeenLastCalledWith(NEVER_STORED);
    cacheLife.mockReset();
    await expect(WorkshopLorePage({ params: Promise.resolve({ locale: 'en', entryId: 'not-an-entry' }) }))
      .rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).toHaveBeenLastCalledWith(NEVER_STORED);
  });

  it('fail the page with the retryable reader error when the manifest is unusable', async () => {
    // A manifest revision no earlier read has kept in the isolate's memo.
    const store = createMemoryWikiDatasetStore();
    publishWorkshopDatasets(store, [{ ...template, title: 'Renamed Characters' }]);
    for (const [key, value] of store.values) harness.store!.values.set(key, value);
    harness.store!.pointer = store.pointer;
    const manifest = [...store.values.keys()].find((key) => key.startsWith(wikiDatasetKeys.dataset('')));
    harness.store!.values.delete(manifest!);
    await expect(WorkshopPackagePage({ params: Promise.resolve({ locale: 'en', packageId: TEMPLATE_PACKAGE_ID }) }))
      .rejects.toBeInstanceOf(WikiDatasetUnavailableError);
  });
});

describe('Workshop Dataset search', () => {
  /** The session a page hands its search provider, as its server render pins it. */
  async function pageSession(page: Promise<unknown>) {
    const header = await page as { props: { children: { props: { session: unknown } } } };
    return header.props.children.props.session as { sourceVersion: string; token: string } | null;
  }

  const params = Promise.resolve({ locale: 'en', packageId: TEMPLATE_PACKAGE_ID });

  it('hands the package pages a session whose token names the search resources', async () => {
    const searched = await withWorkshopSearch(template);
    publishWorkshopDatasets(harness.store!, [searched]);

    const session = await pageSession(WorkshopPackagePage({ params }));
    expect(session).toMatchObject({ sourceVersion: `workshop:${TEMPLATE_PACKAGE_ID}`, searchRevision: searched.search!.searchRevision });
    await expect(pageSession(WorkshopLoreIndexPage({ params }))).resolves.toEqual(session);
    await expect(pageSession(WorkshopLoreCategoryPage({
      params: Promise.resolve({ locale: 'en', packageId: TEMPLATE_PACKAGE_ID, category: 'Places ~2F Factions' }),
    }))).resolves.toEqual(session);

    const response = await getWorkshopSearchResource(
      new Request('https://dao.example.com'),
      { params: Promise.resolve({ resource: `manifest.${session!.token}.json` }) },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable, no-transform');
    expect(await response.text()).toBe(searched.search!.manifest);
  });

  it('hands no session for a Dataset published without search', async () => {
    await expect(pageSession(WorkshopPackagePage({ params }))).resolves.toBeNull();
  });
});
