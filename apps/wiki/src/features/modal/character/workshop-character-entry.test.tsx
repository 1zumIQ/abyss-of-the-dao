import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render as renderElement, screen, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { StandaloneCharacterPage } from '@/app/[locale]/[version]/characters/[name]/_components/StandaloneCharacterPage';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { FAVORITES_STORAGE_KEY } from '@/features/preferences/preferences';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { TestImageAdapterProvider } from '@/shared/testing/catalog-image-adapter';
import {
  TEMPLATE_PACKAGE_ID,
  workshopCharacter,
  workshopEntryUuid,
  workshopImage,
} from '@/shared/testing/workshop-datasets';

import type { CharacterEntry } from './character-entry';
import { CharacterModalShell } from './CharacterModalShell';

const router = vi.hoisted(() => ({ back: vi.fn(), replace: vi.fn(), push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }));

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

const lin = workshopCharacter({
  index: 1,
  title: 'Lin',
  aliases: ['Little Lin'],
  keywords: ['sword', 'lin'],
  summary: 'A swordswoman.',
  body: '# Lin\n\nLin **guards** the gate.',
  images: [workshopImage('nai', 1), workshopImage('female', 2)],
  facets: { gender: '女', realm: 'Golden Core', affiliation: 'Sky Sect' },
  extras: { 'Spirit root': 'Fire' },
});
const entry: CharacterEntry = {
  kind: 'workshop',
  workshop: { packageId: TEMPLATE_PACKAGE_ID, packageTitle: 'Template Characters', document: lin },
};
const packageListHref = `/characters/workshop?package=${encodeURIComponent(TEMPLATE_PACKAGE_ID)}`;
const workshopPageHref = '/workshop/packages/dlc%3Adaoyuan.template_character';

/** Renders inside the root layout's preferences, once stored preferences have been read. */
async function render(element: ReactElement) {
  await act(async () => {
    renderElement(
      <TestImageAdapterProvider>
        <UserPreferencesProvider initialVersion="v55">{element}</UserPreferencesProvider>
      </TestImageAdapterProvider>,
    );
    await Promise.resolve();
  });
}

/** The facts grid's labels and values; the aliases' collapsible text is left to its own tests. */
function facts(container: ParentNode): Array<[string, string]> {
  const grid = container.querySelector('dl.c-info-grid')!;
  return [...grid.querySelectorAll(':scope > div')].map((fact) => [
    fact.querySelector('dt')!.textContent!,
    fact.classList.contains('c-info-grid__alias') ? '' : fact.querySelector('dd')!.textContent!.trim(),
  ]);
}

function expectProvenance(container: HTMLElement, newTab: boolean) {
  const packageLink = within(container).getByRole('link', { name: 'Template Characters' });
  const workshopLink = within(container).getByRole('link', { name: 'View in Workshop' });
  expect(packageLink).toHaveAttribute('href', packageListHref);
  expect(workshopLink).toHaveAttribute('href', workshopPageHref);
  for (const link of [packageLink, workshopLink]) {
    if (newTab) expect(link).toHaveAttribute('target', '_blank');
    else expect(link).not.toHaveAttribute('target');
  }
}

beforeEach(() => {
  for (const mock of Object.values(router)) mock.mockReset();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('the character Modal of a Workshop character', () => {
  function renderModal(surface: 'default' | 'embed' = 'default') {
    return render(
      <ModalInteractionProvider>
        <CharacterModalShell entry={entry} surface={surface} />
      </ModalInteractionProvider>,
    );
  }

  it('shows the Workshop tag, the facts, the extras and the provenance in the builtin layout', async () => {
    await renderModal();

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    expect(dialog).toHaveClass('c-character-modal');
    const titleRow = dialog.querySelector('.c-character-modal__title-row')!;
    expect(within(titleRow as HTMLElement).getByText('Workshop'))
      .toHaveClass('c-character-modal__version-tag--static');
    expect(within(dialog).getAllByText('Little Lin').length).toBeGreaterThan(0);
    expect(facts(dialog)).toEqual([
      ['Aliases', ''],
      ['Keywords', 'sword'],
      ['Gender', '女'],
      ['Realm', 'Golden Core'],
      ['Sect / faction', 'Sky Sect'],
      ['Spirit root', 'Fire'],
      ['Package', 'Template Characters'],
      ['Source release', '1.2.0'],
    ]);
    expectProvenance(dialog, false);
    // The title heads the Modal once; the body keeps its text.
    expect(within(dialog).getAllByRole('heading', { name: 'Lin' })).toHaveLength(1);
    expect(within(dialog).getByText('guards')).toBeInTheDocument();
  });

  it('has no applause, share, version select, sequence navigation or portrait variants', async () => {
    await renderModal();

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    expect(screen.queryByRole('button', { name: /applause/iu })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Previous character' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next character' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    // An image themed `female` is one of the authored images, not a variant the URL names.
    expect(window.location.search).toBe('');
  });

  it('stores its favorite under its Wiki entry ID and closes to the Workshop gallery', async () => {
    await renderModal();

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Add Lin to favorites' }));
    });
    expect(lin.id).toBe(`workshop:${workshopEntryUuid(1)}`);
    expect(JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY)!).data).toEqual([lin.id]);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(router.replace).toHaveBeenCalledWith('/characters/workshop');
  });

  it('links its Wiki page and opens Wiki and Workshop pages in a new tab from an embed', async () => {
    await renderModal('embed');

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    expect(within(dialog).getAllByRole('link', { name: 'Open in Daoyuan WIKI' })[0])
      .toHaveAttribute('href', `/characters/workshop/${workshopEntryUuid(1)}`);
    expectProvenance(dialog, true);
  });
});

describe('the character page of a Workshop character', () => {
  it('shows the Workshop badge, the summary, the facts and the provenance once', async () => {
    await render(<StandaloneCharacterPage entry={entry} />);

    const page = screen.getByRole('main', { name: 'Lin detail page' });
    expect(screen.getByRole('heading', { level: 1, name: 'Lin' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Lin' })).toHaveLength(1);
    expect(within(page).getAllByText('Workshop')).toHaveLength(1);
    expect(within(page).getByText('A swordswoman.')).toBeInTheDocument();
    expect(within(page).getByText('Unknown world')).toBeInTheDocument();
    expect(facts(page).map(([label]) => label)).toEqual([
      'Aliases', 'Keywords', 'Gender', 'Realm', 'Sect / faction', 'Spirit root', 'Package', 'Source release',
    ]);
    expectProvenance(page, false);
    expect(within(page).getByText('guards')).toBeInTheDocument();
  });

  it('has no applause, share, portrait variants or steps between characters', async () => {
    await render(<StandaloneCharacterPage entry={entry} />);

    expect(screen.queryByRole('button', { name: /applause/iu })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Character navigation' })).not.toBeInTheDocument();
  });
});
