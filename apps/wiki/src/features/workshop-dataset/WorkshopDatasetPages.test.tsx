import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render as renderElement, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import type { WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { FAVORITES_STORAGE_KEY } from '@/features/preferences/preferences';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import type { CatalogSearchSession } from '@/shared/search/search-session';
import {
  TEMPLATE_PACKAGE_ID,
  workshopCharacter,
  workshopEntryUuid,
  workshopImage,
  workshopLore,
} from '@/shared/testing/workshop-datasets';

import { WorkshopEntryModalShell } from './WorkshopEntryModalShell';
import { WorkshopEntryPage } from './WorkshopEntryPage';
import { WorkshopLoreCategoryPage, WorkshopLoreIndex, WorkshopPackageGallery } from './WorkshopPackagePages';

const router = vi.hoisted(() => ({ back: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }));
const coordinator = vi.hoisted(() => ({ openRouteModal: vi.fn(), prefetchRouteModal: vi.fn() }));
const searchMocks = vi.hoisted(() => ({ get: vi.fn(), reset: vi.fn(), search: vi.fn(), preload: vi.fn() }));

// The provider's resources and index are tested with the Dataset reader; pages control only its outcomes.
vi.mock('@/shared/search/search-provider', () => ({
  getWikiCatalogSearchProvider: searchMocks.get,
  resetWikiCatalogSearchProvider: searchMocks.reset,
}));

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    useRouter: () => router,
    usePathname: vi.fn(() => window.location.pathname),
    useSearchParams: () => new URLSearchParams(window.location.search),
  });
});
vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  return {
    __esModule: true,
    default: ({ href, prefetch: _prefetch, children, ...props }: {
      href: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', { href, ...props }, children),
  };
});
vi.mock('@/features/modal/navigation/RouteModalCoordinator', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/features/modal/navigation/RouteModalCoordinator')>(),
  useRouteModalCoordinator: () => ({
    ...coordinator,
    cancelRouteModalOpen: () => false,
    redirectCancelledRouteModal: () => false,
    completeRouteModalOpen: () => true,
    isRouteModalOpeningCancelled: () => false,
    trackMountedRouteModal: () => () => undefined,
    isRouteModalOpening: false,
    hasActiveRouteModal: false,
  }),
}));

const PACKAGE_PATH = `/packages/${encodeURIComponent(TEMPLATE_PACKAGE_ID)}`;
const view = { packageId: TEMPLATE_PACKAGE_ID, title: 'Template Characters', characterCount: 1, loreCount: 2 };
const lin = workshopCharacter({
  index: 1,
  title: 'Lin',
  aliases: ['Little Lin'],
  keywords: ['sword'],
  summary: 'A swordswoman.',
  body: 'Lin **guards** the gate.',
  images: [workshopImage('nai', 1), workshopImage('banner', 2)],
  facets: { Realm: 'Golden Core' },
});
const linView = { packageId: TEMPLATE_PACKAGE_ID, packageTitle: 'Template Characters', document: lin };

const searchSession: CatalogSearchSession = {
  sourceVersion: `workshop:${TEMPLATE_PACKAGE_ID}`,
  searchRevision: `sha256:${'a'.repeat(64)}`,
  token: 'b'.repeat(64),
};

/**
 * Renders inside the root layout's preferences and, when the page has one,
 * its search session, once stored preferences have been read.
 */
async function render(element: ReactElement, session: CatalogSearchSession | null = null) {
  await act(async () => {
    renderElement(
      <UserPreferencesProvider initialVersion="v55">
        <CatalogSearchSessionProvider session={session}>{element}</CatalogSearchSessionProvider>
      </UserPreferencesProvider>,
    );
    await Promise.resolve();
  });
}

function searchHits(...keys: string[]) {
  return {
    status: 'success' as const,
    provider: 'orama' as const,
    hits: keys.map((key, index) => ({ key, matchTier: 1 as const, score: keys.length - index, provider: 'orama' as const })),
  };
}

beforeEach(() => {
  for (const mock of [...Object.values(router), ...Object.values(coordinator), ...Object.values(searchMocks)]) mock.mockReset();
  searchMocks.get.mockReturnValue({ search: searchMocks.search, preload: searchMocks.preload });
  window.localStorage.clear();
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('Workshop package gallery', () => {
  it('names its Workshop source and opens a character in the route Modal', async () => {
    await render(
      <WorkshopPackageGallery
        view={view}
        cards={[{ id: lin.id, title: 'Lin', aliases: ['Little Lin'], summary: 'A swordswoman.', portrait: lin.images[0]! }]}
      />,
    );

    expect(screen.getByRole('heading', { level: 1, name: 'Template Characters' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View in Workshop' }))
      .toHaveAttribute('href', '/workshop/packages/dlc%3Adaoyuan.template_character');
    expect(screen.getByRole('link', { name: 'Browse lore' })).toHaveAttribute('href', `${PACKAGE_PATH}/lore`);

    const card = screen.getByRole('link', { name: 'View details of Lin' });
    expect(card).toHaveAttribute('href', `/characters/workshop/${workshopEntryUuid(1)}`);
    fireEvent.click(card);
    expect(coordinator.openRouteModal).toHaveBeenCalledWith(expect.objectContaining({
      targetRoute: {
        href: `/modal/characters/workshop/${workshopEntryUuid(1)}`,
        displayPath: `/characters/workshop/${workshopEntryUuid(1)}`,
      },
      backgroundPath: PACKAGE_PATH,
      targetName: 'Lin',
    }));
  });

  it('shows an empty state for a package without characters', async () => {
    await render(<WorkshopPackageGallery view={{ ...view, characterCount: 0, loreCount: 0 }} cards={[]} />);

    expect(screen.getByRole('status')).toHaveTextContent('This package publishes no characters yet.');
    expect(screen.queryByRole('link', { name: 'Browse lore' })).not.toBeInTheDocument();
  });

  const su = workshopCharacter({ index: 4, title: 'Su', summary: 'A healer.' });
  const cards = [lin, su].map(({ id, title, aliases, summary }) => ({ id, title, aliases, summary, portrait: null }));

  it('shows no search box when the Dataset publishes no search', async () => {
    await render(<WorkshopPackageGallery view={{ ...view, characterCount: 2 }} cards={cards} />);

    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Favorites only' })).toBeInTheDocument();
    expect(searchMocks.get).not.toHaveBeenCalled();
  });

  it('lists the characters its Dataset\'s search finds, in rank order', async () => {
    searchMocks.search.mockResolvedValue(searchHits(`character:${su.id}`));
    await render(<WorkshopPackageGallery view={{ ...view, characterCount: 2 }} cards={cards} />, searchSession);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search characters' }), { target: { value: 'healer' } });
    await waitFor(() => expect(screen.queryByRole('link', { name: 'View details of Lin' })).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: 'View details of Su' })).toBeInTheDocument();
    expect(searchMocks.get).toHaveBeenCalledWith(
      { sourceVersion: `workshop:${TEMPLATE_PACKAGE_ID}`, scope: 'characters' },
      { searchRevision: searchSession.searchRevision, token: searchSession.token },
      [`character:${lin.id}`, `character:${su.id}`],
    );
    expect(searchMocks.search).toHaveBeenCalledWith('healer', expect.any(AbortSignal), { includeContent: true });

    searchMocks.search.mockResolvedValue(searchHits());
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search characters' }), { target: { value: 'nobody' } });
    expect(await screen.findByText('No matching characters')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByRole('searchbox', { name: 'Search characters' })).toHaveValue('');
    expect(screen.getByRole('link', { name: 'View details of Lin' })).toBeInTheDocument();
  });

  it('offers a retry when the search fails', async () => {
    searchMocks.search.mockResolvedValue({ status: 'unavailable', reason: 'provider-failed' });
    await render(<WorkshopPackageGallery view={{ ...view, characterCount: 2 }} cards={cards} />, searchSession);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search characters' }), { target: { value: 'Lin' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Character full-text search is currently unavailable');
    searchMocks.search.mockResolvedValue(searchHits(`character:${lin.id}`));
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'View details of Su' })).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View details of Lin' })).toBeInTheDocument();
  });

  it('stores a favorite as its Workshop entry ID and filters to favorites', async () => {
    await render(<WorkshopPackageGallery view={{ ...view, characterCount: 2 }} cards={cards} />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Add Su to favorites' }));
    });
    expect(JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY)!)).toEqual({ schemaVersion: 2, data: [su.id] });
    expect(screen.getByRole('button', { name: 'Remove Su from favorites' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Favorites only' }));
    expect(screen.getByRole('button', { name: 'Favorites only' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('link', { name: 'View details of Lin' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View details of Su' })).toBeInTheDocument();
  });
});

describe('Workshop Lore list', () => {
  it('lists categories in their given order with links to entries', async () => {
    await render(
      <WorkshopLoreIndex
        view={view}
        categories={[
          { category: 'Places / Cities', entries: [{ id: `workshop:${workshopEntryUuid(3)}`, title: 'Sky City', aliases: [] }] },
          { category: 'Factions', entries: [{ id: `workshop:${workshopEntryUuid(2)}`, title: 'Sky Sect', aliases: [] }] },
        ]}
      />,
    );

    const categories = screen.getByLabelText('Lore categories');
    const links = within(categories).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Places / Cities', 'Sky City', 'Factions', 'Sky Sect']);
    expect(links[0]).toHaveAttribute('href', `${PACKAGE_PATH}/lore/Places%20~2F%20Cities`);
    expect(links[1]).toHaveAttribute('href', `/lore/workshop/${workshopEntryUuid(3)}`);
    expect(screen.getByRole('link', { name: 'Browse characters' })).toHaveAttribute('href', PACKAGE_PATH);
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  const city = { id: `workshop:${workshopEntryUuid(3)}`, title: 'Sky City', aliases: ['Cloud Town'] };
  const sect = { id: `workshop:${workshopEntryUuid(2)}`, title: 'Sky Sect', aliases: [] };
  const categories = [
    { category: 'Places', entries: [city] },
    { category: 'Factions', entries: [sect] },
  ];

  it('answers a search with the ranked entries and their categories', async () => {
    searchMocks.search.mockResolvedValue(searchHits(`lore:${sect.id}`, `lore:${city.id}`));
    await render(<WorkshopLoreIndex view={view} categories={categories} />, searchSession);

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search lore' }), { target: { value: 'Sky' } });
    const results = await screen.findByLabelText('Search results');
    expect(within(results).getAllByRole('link').map((link) => link.textContent)).toEqual(['Sky Sect', 'Sky City']);
    expect(within(results).getByText('Factions')).toBeInTheDocument();
    expect(within(results).getAllByText('Sky').every((mark) => mark.tagName === 'MARK')).toBe(true);
    expect(screen.queryByLabelText('Lore categories')).not.toBeInTheDocument();
    expect(searchMocks.get).toHaveBeenCalledWith(
      { sourceVersion: `workshop:${TEMPLATE_PACKAGE_ID}`, scope: 'lore' },
      expect.anything(),
      [`lore:${city.id}`, `lore:${sect.id}`],
    );

    searchMocks.search.mockResolvedValue(searchHits());
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search lore' }), { target: { value: 'Moon' } });
    expect(await screen.findByText('No matching lore entries')).toBeInTheDocument();
  });

  it('searches the whole Lore index from a category page and lists the category\'s hits', async () => {
    searchMocks.search.mockResolvedValue(searchHits(`lore:${sect.id}`, `lore:${city.id}`));
    await render(
      <WorkshopLoreCategoryPage view={view} category={categories[0]!} loreIds={[city.id, sect.id]} />,
      searchSession,
    );

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search lore' }), { target: { value: 'Sky' } });
    const results = await screen.findByLabelText('Search results');
    expect(within(results).getAllByRole('link').map((link) => link.textContent)).toEqual(['Sky City']);
    // The page heads the category; its results do not repeat it.
    expect(within(results).queryByText('Places')).not.toBeInTheDocument();
    expect(searchMocks.get).toHaveBeenCalledWith(expect.anything(), expect.anything(), [`lore:${city.id}`, `lore:${sect.id}`]);
  });
});

describe('Workshop entry page', () => {
  it('shows facts, every image theme as authored, the body and its provenance', async () => {
    await render(<WorkshopEntryPage view={linView} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Lin' })).toBeInTheDocument();
    expect(screen.getByText('Little Lin')).toBeInTheDocument();
    expect(screen.getByText('Golden Core')).toBeInTheDocument();
    expect(screen.getByText('guards')).toBeInTheDocument();

    const themes = screen.getByRole('group', { name: 'Images of Lin' });
    const [nai, banner] = within(themes).getAllByRole('button');
    expect(nai).toHaveTextContent('nai');
    expect(nai).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(banner!);
    expect(banner).toHaveTextContent('banner');
    expect(banner).toHaveAttribute('aria-pressed', 'true');

    const provenance = screen.getByRole('region', { name: 'Source' });
    // The Workshop badge heads the entry once; the provenance does not repeat it.
    expect(screen.getAllByText('Workshop')).toHaveLength(1);
    expect(within(provenance).getByRole('link', { name: 'Template Characters' })).toHaveAttribute('href', PACKAGE_PATH);
    expect(within(provenance).getByText('1.2.0')).toBeInTheDocument();
    expect(within(provenance).getByRole('link', { name: 'View in Workshop' }))
      .toHaveAttribute('href', '/workshop/packages/dlc%3Adaoyuan.template_character');
    expect(screen.queryByRole('button', { name: /applause/iu })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Lin to favorites' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows a Lore entry without images in one column with its category', async () => {
    const sect: WikiEntryDocument = workshopLore({ index: 2, title: 'Sky Sect', category: 'Factions' });
    await render(<WorkshopEntryPage view={{ ...linView, document: sect }} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Sky Sect' })).toBeInTheDocument();
    expect(screen.getAllByText('Factions')).toHaveLength(1);
    expect(screen.queryByRole('group', { name: 'Images of Sky Sect' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /favorite/iu })).not.toBeInTheDocument();
  });
});

describe('Workshop entry page repetition', () => {
  it('shows the title, a repeated keyword and a shared image theme once', async () => {
    const image = linView.document.images[0]!;
    const document = {
      ...linView.document,
      title: 'Lin',
      aliases: ['Little Lin'],
      keywords: ['Lin', 'little lin'],
      summary: '',
      body: '# Lin\n\nA guard.\n\n## Lin\n\n### Basics\n\nShe guards.',
      images: [
        { ...image, theme: 'default' },
        { ...image, url: `${image.url}?second`, theme: 'default' },
      ],
    } as WikiEntryDocument;
    await render(<WorkshopEntryPage view={{ ...linView, document }} />);

    expect(screen.getAllByRole('heading', { name: 'Lin' })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Basics' })).toBeInTheDocument();
    expect(screen.queryByText('Keywords')).not.toBeInTheDocument();
    expect(screen.getAllByText('Little Lin')).toHaveLength(1);
    const themes = screen.getByRole('group', { name: 'Images of Lin' });
    expect(within(themes).getAllByRole('button').map((button) => button.textContent)).toEqual(['1', '2']);
    expect(within(themes).getAllByRole('button')[0]).toHaveAttribute('title', 'Image theme: default');
  });
});

describe('Workshop entry Modal', () => {
  function renderModal(surface?: 'embed') {
    return render(
      <ModalInteractionProvider>
        <WorkshopEntryModalShell view={linView} surface={surface} />
      </ModalInteractionProvider>,
    );
  }

  it('shows the entry as a dialog and closes to its package without history', async () => {
    await renderModal();

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    expect(within(dialog).getAllByText('Workshop').length).toBeGreaterThan(0);
    expect(within(dialog).getByText('A swordswoman.')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add Lin to favorites' }));
    });
    expect(JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY)!).data).toEqual([lin.id]);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(router.replace).toHaveBeenCalledWith(PACKAGE_PATH);
  });

  it('opens Wiki and Workshop pages in a new tab from an embed', async () => {
    await renderModal('embed');

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    expect(within(dialog).getByRole('link', { name: 'Template Characters' })).toHaveAttribute('target', '_blank');
    expect(within(dialog).getByRole('link', { name: 'View in Workshop' })).toHaveAttribute('target', '_blank');
  });
});
