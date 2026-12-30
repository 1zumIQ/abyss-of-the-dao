import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { messages as workshopMessages } from '@/shared/workshop/messages';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import { WikiCatalogDataProvider } from '@/shared/catalog/provider';
import { WORKSHOP_LORE_DIRECTORY_PATH } from '@/shared/workshop/lore-directory';
import type { CatalogSearchSession } from '@/shared/search/search-session';
import { MOD_PACKAGE_ID, TEMPLATE_PACKAGE_ID, workshopEntryUuid, workshopLore } from '@/shared/testing/workshop-datasets';
import type { LoreListGroup, WorkshopLoreEntry, WorkshopLoreSource } from './lore-source';
import { messages } from './messages';
import { WorkshopLoreCatalog } from './WorkshopLoreCatalog';
import { RenderedWorkshopLorePage } from '@/tooling/testing/rendered-entries';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, 'en', key, parameters);

const searchMocks = vi.hoisted(() => ({ get: vi.fn(), reset: vi.fn(), search: vi.fn(), preload: vi.fn() }));
const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn(), back: vi.fn() }));

// The provider's resources and index are tested with the Dataset reader; pages control only its outcomes.
vi.mock('@/shared/search/search-provider', () => ({
  getWikiCatalogSearchProvider: searchMocks.get,
  resetWikiCatalogSearchProvider: searchMocks.reset,
}));
vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    usePathname: () => window.location.pathname,
    useRouter: () => router,
  });
});
vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: ({ href, prefetch: _prefetch, children, ...props }: { href: string; prefetch?: boolean | null; children?: ReactNode }) => (
      React.createElement('a', { href, ...props }, children)
    ),
    useLinkStatus: () => ({ pending: false }),
  };
});

const TEMPLATE = { packageId: TEMPLATE_PACKAGE_ID, title: 'Template Characters' };
const SKY = { packageId: MOD_PACKAGE_ID, title: 'Sky City' };
const city: WorkshopLoreEntry = { id: `workshop:${workshopEntryUuid(3)}`, packageId: TEMPLATE_PACKAGE_ID, category: 'Places / Cities', title: 'Sky City', keys: ['Cloud City'] };
const sect: WorkshopLoreEntry = { id: `workshop:${workshopEntryUuid(2)}`, packageId: TEMPLATE_PACKAGE_ID, category: 'Factions', title: 'Sky Sect', keys: [] };
const guild: WorkshopLoreEntry = { id: `workshop:${workshopEntryUuid(8)}`, packageId: MOD_PACKAGE_ID, category: 'Factions', title: 'Merchant Guild', keys: [] };
const source: WorkshopLoreSource = { kind: 'workshop', packages: [TEMPLATE, SKY] };
const workshop = {
  packageId: TEMPLATE_PACKAGE_ID, packageTitle: TEMPLATE.title, packageEntries: [], releases: ['1.2.0', '1.1.0'],
  document: workshopLore({ index: 2, title: sect.title, category: sect.category, body: 'The sect floats.' }),
};
const groups: LoreListGroup<WorkshopLoreEntry>[] = [
  { category: 'Places / Cities', count: 1, entries: [city] },
  { category: 'Factions', count: 2, entries: [sect, guild] },
];

const searchSession: CatalogSearchSession = {
  sourceVersion: 'workshop',
  searchRevision: `sha256:${'a'.repeat(64)}`,
  token: 'b'.repeat(64),
};

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

type List = Readonly<{ source: WorkshopLoreSource; groups: LoreListGroup<WorkshopLoreEntry>[] }>;

/** The Workshop list page, whose server render hands it the list and search session. */
function renderCatalog(list: List = { source, groups }, session: CatalogSearchSession | null = null) {
  return render(
    <CatalogSearchSessionProvider session={session}>
      <MobileShell tabs={[]} title="Wiki" linkComponent={TestLink}>
        <WorkshopLoreCatalog {...list} />
      </MobileShell>
    </CatalogSearchSessionProvider>,
  );
}

/**
 * A Workshop Lore entry page, which loads the list and search session from
 * the directory route; `serve` answers that and any other fetch.
 */
function renderEntry(serve: (path: string) => Response | Promise<Response> = directoryResponse()) {
  const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => serve(String(input)));
  render(
    <SWRConfig value={{ provider: () => new Map(), shouldRetryOnError: false }}>
      <MobileShell tabs={[]} title="Wiki" linkComponent={TestLink}>
        <RenderedWorkshopLorePage workshop={workshop} />
      </MobileShell>
    </SWRConfig>,
  );
  return fetch;
}

function directoryResponse(list: List = { source, groups }, session: CatalogSearchSession | null = null) {
  return (path: string) => {
    expect(path).toBe(WORKSHOP_LORE_DIRECTORY_PATH);
    return Response.json({ ...list, searchSession: session });
  };
}

function reader() {
  return screen.getByLabelText(t('loreContent'));
}

/** The overview's category cards: each category, which the card's first link names, and how many sample entries it links. */
function categoryCards() {
  return within(within(reader()).getByLabelText(t('loreCategories'))).getAllByRole('article').map((card) => {
    const category = within(card).getAllByRole('link')[0]!.textContent!;
    return [category, within(within(card).getByLabelText(t('categoryExamples', { p0: category }))).getAllByRole('link').length];
  });
}

/** The entry card an entry's title links from. */
function entryCard(list: HTMLElement, title: string) {
  return within(list).getAllByRole('article').find((card) => within(card).queryByRole('link', { name: title }))!;
}

function directory() {
  return screen.getAllByRole('navigation', { name: t('loreDirectory') })[0]!;
}

function searchHits(...keys: string[]) {
  return {
    status: 'success' as const,
    provider: 'orama' as const,
    hits: keys.map((key, index) => ({ key, matchTier: 1 as const, score: keys.length - index, provider: 'orama' as const })),
  };
}

beforeEach(() => {
  for (const mock of Object.values(searchMocks)) mock.mockReset();
  for (const mock of Object.values(router)) mock.mockReset();
  searchMocks.get.mockReturnValue({ search: searchMocks.search, preload: searchMocks.preload });
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  window.history.replaceState(null, '', '/vws/lore');
});

afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('Workshop Lore on the builtin Lore pages', () => {
  it('uses the list directory and search session on the first entry without downloading them again', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async (path) => directoryResponse()(String(path)));
    const view = render(
      <CatalogSearchSessionProvider session={searchSession}>
        <WorkshopLoreCatalog source={source} groups={groups} />
      </CatalogSearchSessionProvider>,
      { wrapper: ({ children }) => (
        <WikiCatalogDataProvider>
          <MobileShell tabs={[]} title="Wiki" linkComponent={TestLink}>{children}</MobileShell>
        </WikiCatalogDataProvider>
      ) },
    );
    fireEvent.click(within(reader()).getByRole('link', { name: sect.title }));
    window.history.pushState(null, '', router.push.mock.lastCall![0]);
    view.rerender(<RenderedWorkshopLorePage workshop={workshop} />);

    expect(await within(directory()).findByRole('link', { name: guild.title })).toBeInTheDocument();
    expect(screen.getAllByRole('searchbox', { name: t('searchLore') })[0]).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalledWith(WORKSHOP_LORE_DIRECTORY_PATH);
  });

  it('shows the builtin overview with the Workshop as its source and entry links to Workshop routes', () => {
    renderCatalog();

    expect(within(reader()).getByRole('heading', { level: 1, name: t('lore') })).toBeInTheDocument();
    const properties = within(reader()).getByLabelText(t('pageProperties'));
    expect(within(properties).getByText(translate(workshopMessages, 'en', 'workshopSource'))).toBeInTheDocument();
    expect(within(properties).getByText(t('entryCount', { count: 3 }))).toBeInTheDocument();
    expect(categoryCards()).toEqual([['Places / Cities', 1], ['Factions', 2]]);
    expect(within(reader()).getByRole('link', { name: 'Places / Cities' }))
      .toHaveAttribute('href', '/vws/lore?category=Places+%2F+Cities');
    expect(within(reader()).getByRole('link', { name: 'Merchant Guild' }))
      .toHaveAttribute('href', `/vws/lore/${workshopEntryUuid(8)}`);
    // "Sky City" is an entry and a package: the directory links both.
    expect(within(directory()).getAllByRole('link', { name: 'Sky City' }).map((link) => link.getAttribute('href')))
      .toEqual([`/vws/lore?package=${encodeURIComponent(MOD_PACKAGE_ID)}`, `/vws/lore/${workshopEntryUuid(3)}`]);
    // The catalog publishes no Workshop search: no search box, here or in the mobile chrome.
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('searchLore') })).not.toBeInTheDocument();
  });

  it('shows a category on the same page, named in the query, and returns to the overview on Back', async () => {
    renderCatalog();

    fireEvent.click(within(reader()).getByRole('link', { name: 'Factions' }));
    expect(window.location.pathname).toBe('/vws/lore');
    expect(new URLSearchParams(window.location.search).get('category')).toBe('Factions');
    expect(within(reader()).getByRole('heading', { level: 1, name: 'Factions' })).toBeInTheDocument();
    const entries = within(reader()).getByLabelText(t('categoryEntries', { p0: 'Factions' }));
    expect(within(entries).getAllByRole('link').map((link) => link.textContent)).toEqual(['Sky Sect', 'Merchant Guild']);
    // Each card names its package where a builtin card names its number.
    expect(within(entryCard(entries, 'Merchant Guild')).getByText('Sky City')).toBeInTheDocument();
    expect(within(directory()).getByRole('link', { name: /^Factions\s*2$/u })).toHaveAttribute('aria-current', 'page');

    act(() => window.history.back());
    await waitFor(() => expect(within(reader()).getByRole('heading', { level: 1, name: t('lore') })).toBeInTheDocument());
    expect(window.location.search).toBe('');
  });

  it('narrows to the package a link names, and offers every package in the directory', () => {
    window.history.replaceState(null, '', `/vws/lore?package=${encodeURIComponent(MOD_PACKAGE_ID)}`);
    renderCatalog();

    expect(categoryCards()).toEqual([['Factions', 1]]);
    const packages = within(directory()).getByRole('region', { name: t('package') });
    expect(within(packages).getByRole('link', { name: 'Sky City', current: true })).toBeInTheDocument();
    // A category link keeps the package.
    expect(within(reader()).getByRole('link', { name: 'Factions' }))
      .toHaveAttribute('href', `/vws/lore?package=${encodeURIComponent(MOD_PACKAGE_ID)}&category=Factions`);

    fireEvent.click(within(packages).getByRole('link', { name: t('allPackages') }));
    expect(window.location.search).toBe('');
    expect(categoryCards()).toEqual([['Places / Cities', 1], ['Factions', 2]]);
  });

  it.each([['en', ''], ['zh', '/zh']] as const)('keeps the search when a link changes the package in %s', async (locale, prefix) => {
    const copy = (key: keyof typeof messages.en) => translate(messages, locale, key);
    searchMocks.search.mockResolvedValue(searchHits());
    window.history.replaceState(null, '', `${prefix}/vws/lore?q=sky`);
    render(
      <LocaleProvider initialLocale={locale} localeAddress="">
        <CatalogSearchSessionProvider session={searchSession}>
          <MobileShell tabs={[]} title="Wiki" linkComponent={TestLink}>
            <WorkshopLoreCatalog source={source} groups={groups} />
          </MobileShell>
        </CatalogSearchSessionProvider>
      </LocaleProvider>,
    );
    const list = screen.getAllByRole('navigation', { name: copy('loreDirectory') })[0]!;
    const packages = within(list).getByRole('region', { name: copy('package') });

    expect(fireEvent.click(within(packages).getByRole('link', { name: 'Sky City' }))).toBe(false);
    expect(window.location.pathname).toBe(`${prefix}/vws/lore`);
    expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({ package: MOD_PACKAGE_ID, q: 'sky' });
    expect(await within(packages).findByRole('link', { name: 'Sky City', current: true })).toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('ignores a package and a category the list does not name', () => {
    window.history.replaceState(null, '', '/vws/lore?package=dlc%3Aunknown.package&category=Moons');
    renderCatalog();

    expect(within(reader()).getByRole('heading', { level: 1, name: t('lore') })).toBeInTheDocument();
    expect(categoryCards()).toEqual([['Places / Cities', 1], ['Factions', 2]]);
  });

  it('offers no package choice for a list of one package', () => {
    renderCatalog({ source: { kind: 'workshop', packages: [TEMPLATE] }, groups: [{ category: 'Factions', count: 1, entries: [sect] }] });

    expect(within(directory()).queryByRole('region', { name: t('package') })).not.toBeInTheDocument();
  });

  it('shows the builtin empty state for a catalog without Workshop Lore', () => {
    renderCatalog({ source: { kind: 'workshop', packages: [] }, groups: [] });

    expect(within(reader()).getByRole('status')).toHaveTextContent(t('noWorkshopLore'));
  });

  it('answers a search with the builtin result cards over every Workshop entry, narrowed to the package', async () => {
    searchMocks.search.mockResolvedValue(searchHits(`lore:${guild.id}`, `lore:${city.id}`));
    renderCatalog({ source, groups }, searchSession);

    fireEvent.change(screen.getAllByRole('searchbox', { name: t('searchLore') })[0]!, { target: { value: 'Sky' } });
    const results = await within(reader()).findByLabelText(t('loreSearchResults'));
    expect(within(results).getAllByRole('link').map((link) => link.textContent)).toEqual(['Merchant Guild', 'Sky City']);
    expect(within(results).getByRole('link', { name: 'Sky City' })).toHaveAttribute(
      'href',
      `/vws/lore/${workshopEntryUuid(3)}?q=Sky`,
    );
    // A result card names the category, then the package.
    expect(within(entryCard(results, 'Merchant Guild')).getByText('Factions Sky City')).toBeInTheDocument();
    expect(searchMocks.get).toHaveBeenCalledWith(
      { sourceVersion: 'workshop', scope: 'lore' },
      expect.anything(),
      [`lore:${city.id}`, `lore:${sect.id}`, `lore:${guild.id}`],
    );

    // The package narrows the hits; the search still holds every entry.
    fireEvent.click(within(within(directory()).getByRole('region', { name: t('package') })).getByRole('link', { name: 'Template Characters' }));
    expect(new URLSearchParams(window.location.search).get('q')).toBe('Sky');
    expect(within(within(reader()).getByLabelText(t('loreSearchResults'))).getAllByRole('link').map((link) => link.textContent))
      .toEqual(['Sky City']);
    expect(searchMocks.get).toHaveBeenLastCalledWith(
      { sourceVersion: 'workshop', scope: 'lore' },
      expect.anything(),
      [`lore:${city.id}`, `lore:${sect.id}`, `lore:${guild.id}`],
    );
  });
});

describe('a Workshop Lore entry page', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', `/vws/lore/${workshopEntryUuid(2)}`);
  });

  it('renders the entry beside the Workshop Lore directory, the entry and its category marked current', async () => {
    renderEntry();

    expect(within(reader()).getByText('The sect floats.')).toBeInTheDocument();
    expect(within(reader()).queryByRole('heading', { level: 1, name: t('lore') })).not.toBeInTheDocument();
    const current = await within(directory()).findByRole('link', { name: 'Sky Sect' });
    expect(current).toHaveAttribute('aria-current', 'page');
    const category = within(directory()).getAllByRole('group').find((group) => within(group).queryByRole('link', { name: 'Sky Sect' }));
    expect(category).toHaveAttribute('open');
    expect(within(directory()).getByRole('link', { name: /^Factions/u })).not.toHaveAttribute('aria-current');
    expect(within(directory()).getByRole('link', { name: 'Merchant Guild' })).not.toHaveAttribute('aria-current');
    const packages = within(directory()).getByRole('region', { name: t('package') });
    expect(within(packages).getByRole('group')).not.toHaveAttribute('open');
    fireEvent.click(within(packages).getByText(t('package')));
    expect(within(packages).getByRole('link', { name: t('allPackages'), current: true })).toBeInTheDocument();
  });

  it('keeps the open entry as the mobile title when the directory search shows a different entry', async () => {
    searchMocks.search.mockResolvedValue(searchHits(`lore:${guild.id}`));
    renderEntry(directoryResponse({ source, groups }, searchSession));

    fireEvent.change((await screen.findAllByRole('searchbox', { name: t('searchLore') }))[0]!, { target: { value: 'Merchant' } });
    await waitFor(() => expect(within(directory()).queryByRole('link', { name: sect.title })).not.toBeInTheDocument());
    expect(within(screen.getByRole('banner')).getByRole('heading', { level: 1, name: sect.title })).toBeInTheDocument();
    expect(within(directory()).getByRole('link', { name: t('loreOverview') })).not.toHaveAttribute('aria-current');
  });

  it('shows the selected edition in both the mobile title and the reader', async () => {
    const user = userEvent.setup();
    const earlier = workshopLore({ index: 2, title: 'Old Sect', category: sect.category, body: 'A grounded sect.', version: '1.1.0' });
    renderEntry((path) => (path === WORKSHOP_LORE_DIRECTORY_PATH
      ? directoryResponse()(path)
      : Response.json({ document: earlier })));

    await user.click(within(reader()).getByRole('button', { name: translate(workshopMessages, 'en', 'packageRelease') }));
    await user.click(await screen.findByRole('menuitemradio', { name: '1.1.0' }));
    expect(await within(reader()).findByText(earlier.body)).toBeInTheDocument();
    expect(within(screen.getByRole('banner')).getByRole('heading', { name: earlier.title })).toBeInTheDocument();
  });

  it('opens the list\'s category from the directory as a route change, not in place', async () => {
    renderEntry();

    fireEvent.click(await within(directory()).findByRole('link', { name: /^Places \/ Cities/u }));
    expect(router.push).toHaveBeenCalledWith('/vws/lore?category=Places+%2F+Cities');
    expect(window.location.pathname).toBe(`/vws/lore/${workshopEntryUuid(2)}`);
  });

  it('shows the entry while the directory loads, and offers to load a directory that failed again', async () => {
    let answer: (response: Response) => void = () => undefined;
    const fetch = renderEntry(() => new Promise((resolve) => { answer = resolve; }));

    // The stored entry renders before the browser has a directory.
    expect(within(reader()).getByText('The sect floats.')).toBeInTheDocument();
    expect(within(directory()).getByRole('status')).toHaveTextContent(t('loadingLoreDirectory'));
    await act(async () => answer(new Response(null, { status: 503 })));
    const failure = within(directory()).getByRole('alert');
    expect(failure).toHaveTextContent(t('loreDirectoryUnavailable'));

    fetch.mockImplementation(async (input) => directoryResponse()(String(input)));
    fireEvent.click(within(failure).getByRole('button', { name: t('reload') }));
    expect(await within(directory()).findByRole('link', { name: 'Sky Sect' })).toHaveAttribute('aria-current', 'page');
  });
});
