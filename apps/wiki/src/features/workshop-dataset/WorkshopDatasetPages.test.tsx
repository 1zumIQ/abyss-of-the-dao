import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render as renderElement, screen, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import type { WikiEntryDocument } from '@daoyuan/content/wiki-dataset';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { FAVORITES_STORAGE_KEY } from '@/features/preferences/preferences';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import {
  TEMPLATE_PACKAGE_ID,
  workshopCharacter,
  workshopImage,
  workshopLore,
} from '@/shared/testing/workshop-datasets';

import { WorkshopEntryModalShell } from './WorkshopEntryModalShell';
import { WorkshopEntryPage } from './WorkshopEntryPage';

const router = vi.hoisted(() => ({ back: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }));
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

const lin = workshopCharacter({
  index: 1,
  title: 'Lin',
  aliases: ['Little Lin'],
  keywords: ['sword'],
  summary: 'A swordswoman.',
  body: 'Lin **guards** the gate.',
  images: [workshopImage('nai', 1), workshopImage('banner', 2)],
  facets: { gender: '女', realm: 'Golden Core', affiliation: 'Sky Sect' },
  extras: { 'Spirit root': 'Fire' },
});
const linView = { packageId: TEMPLATE_PACKAGE_ID, packageTitle: 'Template Characters', document: lin };

/** Renders inside the root layout's preferences, once stored preferences have been read. */
async function render(element: ReactElement) {
  await act(async () => {
    renderElement(<UserPreferencesProvider initialVersion="v55">{element}</UserPreferencesProvider>);
    await Promise.resolve();
  });
}

beforeEach(() => {
  for (const mock of [...Object.values(router), ...Object.values(coordinator)]) mock.mockReset();
  window.localStorage.clear();
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('Workshop entry page', () => {
  it('shows facts, every image theme as authored, the body and its provenance', async () => {
    await render(<WorkshopEntryPage view={linView} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Lin' })).toBeInTheDocument();
    expect(screen.getByText('Little Lin')).toBeInTheDocument();
    const facts = document.querySelector('dl[aria-label="Entry properties"]')!;
    expect([...facts.querySelectorAll(':scope > div')].map((fact) => [fact.querySelector('dt')!.textContent, fact.querySelector('dd')!.textContent]))
      .toEqual([
        ['Aliases', 'Little Lin'],
        ['Keywords', 'sword'],
        ['Gender', '女'],
        ['Realm', 'Golden Core'],
        ['Sect / faction', 'Sky Sect'],
        ['Spirit root', 'Fire'],
      ]);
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
    expect(within(provenance).getByRole('link', { name: 'Template Characters' }))
      .toHaveAttribute('href', `/characters/workshop?package=${encodeURIComponent(TEMPLATE_PACKAGE_ID)}`);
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

  it('shows the entry as a dialog and closes to its list without history', async () => {
    await renderModal();

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    expect(within(dialog).getAllByText('Workshop').length).toBeGreaterThan(0);
    expect(within(dialog).getByText('A swordswoman.')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add Lin to favorites' }));
    });
    expect(JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY)!).data).toEqual([lin.id]);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(router.replace).toHaveBeenCalledWith('/characters/workshop');
  });

  it('opens Wiki and Workshop pages in a new tab from an embed', async () => {
    await renderModal('embed');

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    expect(within(dialog).getByRole('link', { name: 'Template Characters' })).toHaveAttribute('target', '_blank');
    expect(within(dialog).getByRole('link', { name: 'View in Workshop' })).toHaveAttribute('target', '_blank');
  });
});
