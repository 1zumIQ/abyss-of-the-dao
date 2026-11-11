import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import {
  TEMPLATE_PACKAGE_ID,
  workshopCharacter,
  workshopEntryUuid,
  workshopImage,
  workshopLore,
} from '@/shared/testing/workshop-datasets';

import { WorkshopEntryModalShell } from './WorkshopEntryModalShell';
import { WorkshopEntryPage } from './WorkshopEntryPage';
import { WorkshopLoreIndex, WorkshopPackageGallery } from './WorkshopPackagePages';

const router = vi.hoisted(() => ({ back: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }));
const coordinator = vi.hoisted(() => ({ openRouteModal: vi.fn(), prefetchRouteModal: vi.fn() }));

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

beforeEach(() => {
  for (const mock of [...Object.values(router), ...Object.values(coordinator)]) mock.mockReset();
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('Workshop package gallery', () => {
  it('names its Workshop source and opens a character in the route Modal', () => {
    render(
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

  it('shows an empty state for a package without characters', () => {
    render(<WorkshopPackageGallery view={{ ...view, characterCount: 0, loreCount: 0 }} cards={[]} />);

    expect(screen.getByRole('status')).toHaveTextContent('This package publishes no characters yet.');
    expect(screen.queryByRole('link', { name: 'Browse lore' })).not.toBeInTheDocument();
  });
});

describe('Workshop Lore list', () => {
  it('lists categories in their given order with links to entries', () => {
    render(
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
  });
});

describe('Workshop entry page', () => {
  it('shows facts, every image theme as authored, the body and its provenance', () => {
    render(<WorkshopEntryPage view={linView} />);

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
  });

  it('shows a Lore entry without images in one column with its category', () => {
    const sect: WikiEntryDocument = workshopLore({ index: 2, title: 'Sky Sect', category: 'Factions' });
    render(<WorkshopEntryPage view={{ ...linView, document: sect }} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Sky Sect' })).toBeInTheDocument();
    expect(screen.getAllByText('Factions')).toHaveLength(1);
    expect(screen.queryByRole('group', { name: 'Images of Sky Sect' })).not.toBeInTheDocument();
  });
});

describe('Workshop entry page repetition', () => {
  it('shows the title, a repeated keyword and a shared image theme once', () => {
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
    render(<WorkshopEntryPage view={{ ...linView, document }} />);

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

  it('shows the entry as a dialog and closes to its package without history', () => {
    renderModal();

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    expect(within(dialog).getAllByText('Workshop').length).toBeGreaterThan(0);
    expect(within(dialog).getByText('A swordswoman.')).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(router.replace).toHaveBeenCalledWith(PACKAGE_PATH);
  });

  it('opens Wiki and Workshop pages in a new tab from an embed', () => {
    renderModal('embed');

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    expect(within(dialog).getByRole('link', { name: 'Template Characters' })).toHaveAttribute('target', '_blank');
    expect(within(dialog).getByRole('link', { name: 'View in Workshop' })).toHaveAttribute('target', '_blank');
  });
});
