import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render as renderElement, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
import type { ModalCharacterSequenceEntry } from '@/features/modal/navigation/character-sequence';
import { resolveRootSlotModalRoute } from '@/features/modal/navigation/source-resolvers';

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
  workshop: { packageId: TEMPLATE_PACKAGE_ID, packageTitle: 'Template Characters', document: lin, packageEntries: [], releases: ['1.2.0'] },
};
const suId = `workshop:${workshopEntryUuid(4)}`;
const skySectId = `workshop:${workshopEntryUuid(5)}`;
/** Lin with the package's other entries, which her body names. */
const linkingEntry: CharacterEntry = {
  kind: 'workshop',
  workshop: {
    ...entry.workshop,
    document: { ...lin, body: 'Lin trains with Little Su in the Sky Sect.' },
    packageEntries: [
      { id: suId, kind: 'character', title: 'Su', aliases: ['Little Su'] },
      { id: skySectId, kind: 'lore', title: 'Sky Sect', aliases: [], category: 'Factions' },
    ],
  },
};
const MODAL_NAVIGATION_OPTIONS = { scroll: false };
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

/** The facts panel's labels and values; the alias tokens are left to the panel's own tests. */
function facts(container: ParentNode): Array<[string, string]> {
  const grid = container.querySelector('dl.c-facts')!;
  return [...grid.querySelectorAll(':scope > div')].map((fact) => [
    fact.querySelector('dt')!.textContent!,
    // A filterable fact's value; its hidden "Filtered" confirmation is not part of it.
    fact.classList.contains('c-facts__aliases') ? '' : (fact.querySelector('.c-facts__value') ?? fact.querySelector('dd'))!.textContent!.trim(),
  ]);
}

/**
 * The provenance is no part of the facts: the entry's info action opens it,
 * in a popover outside the container.
 */
function expectProvenance(container: HTMLElement, newTab: boolean) {
  expect(container.querySelector('dl.c-workshop-provenance')).toBeNull();
  fireEvent.click(within(container).getAllByRole('button', { name: 'Source' })[0]);
  const info = screen.getByRole('dialog', { name: 'Source' });
  expect([...info.querySelectorAll('dl.c-workshop-provenance > div')].map((fact) => [
    fact.querySelector('dt')!.textContent!,
    fact.querySelector('dd')!.textContent!.trim(),
  ])).toEqual([['Package', 'Template Characters'], ['Release', '1.2.0']]);
  const packageLink = within(info).getByRole('link', { name: 'Template Characters' });
  const workshopLink = within(info).getByRole('link', { name: 'View in Workshop' });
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
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

describe('the character Modal of a Workshop character', () => {
  function renderModal(
    surface: 'default' | 'embed' = 'default',
    shownEntry: CharacterEntry = entry,
    characterSequenceEntries: readonly ModalCharacterSequenceEntry[] = [],
  ) {
    return render(
      <ModalInteractionProvider initialState={{ variant: 'gallery', characterSequenceEntries, resolveRoute: resolveRootSlotModalRoute }}>
        <CharacterModalShell entry={shownEntry} surface={surface} />
      </ModalInteractionProvider>,
    );
  }

  it('shows the builtin facts alone in the grid and the provenance below it, in the builtin layout', async () => {
    await renderModal();

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    expect(dialog).toHaveClass('c-character-modal');
    // One release has a document: its version is a tag, with nothing to choose.
    const titleRow = dialog.querySelector('.c-character-modal__title-row')!;
    expect(within(titleRow as HTMLElement).getByText('Workshop 1.2.0').parentElement)
      .toHaveClass('c-character-modal__version-tag--static');
    expect(screen.queryByRole('button', { name: 'Package release' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Detail version' })).not.toBeInTheDocument();
    expect(within(dialog).getAllByText('Little Lin').length).toBeGreaterThan(0);
    expect(facts(dialog)).toEqual([
      ['Aliases', ''],
      ['World', '未知'],
      ['Faction', 'Sky Sect'],
      ['Realm', 'Golden Core'],
      ['Gender', '女'],
    ]);
    expectProvenance(dialog, false);
    // The published body keeps its own heading, even when it repeats the entry title.
    expect(within(dialog).getAllByRole('heading', { name: 'Lin' })).toHaveLength(2);
    expect(within(dialog).getByText('guards')).toBeInTheDocument();
  });

  it('has no applause, share or portrait variants', async () => {
    await renderModal();

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    expect(screen.queryByRole('button', { name: /applause/iu })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument();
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

  it('switches between the releases of its package that have a document, in place', async () => {
    const user = userEvent.setup();
    const earlier = {
      ...lin,
      body: 'Lin as release 1.1.0 had her.',
      sources: [{ ...lin.sources[0]!, version: '1.1.0' }],
    };
    const fetchEdition = vi.fn(async () => Response.json({ document: earlier }));
    vi.stubGlobal('fetch', fetchEdition);
    await renderModal('default', { kind: 'workshop', workshop: { ...entry.workshop, releases: ['1.2.0', '1.1.0'] } });

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    const trigger = within(dialog).getByRole('button', { name: 'Package release' });
    expect(trigger).toHaveTextContent('Workshop 1.2.0');
    await user.click(trigger);
    expect((await screen.findAllByRole('menuitemradio')).map((item) => item.textContent)).toEqual(['1.2.0Latest', '1.1.0']);
    await user.click(screen.getByRole('menuitemradio', { name: '1.1.0' }));

    expect(await within(dialog).findByText('Lin as release 1.1.0 had her.')).toBeInTheDocument();
    expect(fetchEdition).toHaveBeenCalledWith(`/api/v1/workshop-entries/character/${workshopEntryUuid(1)}/releases/1.1.0`);
    expect(within(dialog).getByRole('button', { name: 'Package release' })).toHaveTextContent('Workshop 1.1.0');
    // The route stays the entry's: the release is the Modal's own state.
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();

    // The newest release is the document the route gave: no second read.
    await user.click(within(dialog).getByRole('button', { name: 'Package release' }));
    await user.click(await screen.findByRole('menuitemradio', { name: '1.2.0' }));
    expect(within(dialog).getByText('guards')).toBeInTheDocument();
    expect(fetchEdition).toHaveBeenCalledTimes(1);
  });

  it('keeps the release it shows when another cannot be read', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })));
    await renderModal('default', { kind: 'workshop', workshop: { ...entry.workshop, releases: ['1.2.0', '1.1.0'] } });

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    await user.click(within(dialog).getByRole('button', { name: 'Package release' }));
    await user.click(await screen.findByRole('menuitemradio', { name: '1.1.0' }));

    await vi.waitFor(() => expect(within(dialog).getByRole('button', { name: 'Package release' })).not.toHaveAttribute('aria-busy'));
    expect(within(dialog).getByRole('button', { name: 'Package release' })).toHaveTextContent('Workshop 1.2.0');
    expect(within(dialog).getByText('guards')).toBeInTheDocument();
  });

  it('steps through the Workshop gallery\'s filtered characters', async () => {
    await renderModal('default', entry, [{ workshopEntryId: suId }, { workshopEntryId: lin.id }]);

    fireEvent.click(screen.getByRole('button', { name: 'Next character' }));
    expect(router.replace).toHaveBeenLastCalledWith(`/modal/characters/workshop/${workshopEntryUuid(4)}`, MODAL_NAVIGATION_OPTIONS);
    fireEvent.click(screen.getByRole('button', { name: 'Previous character' }));
    expect(router.replace).toHaveBeenLastCalledWith(`/modal/characters/workshop/${workshopEntryUuid(4)}`, MODAL_NAVIGATION_OPTIONS);
  });

  it('leaves its steps disabled without a sequence, as a builtin character does', async () => {
    await renderModal();

    expect(screen.getByRole('button', { name: 'Previous character' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next character' })).toBeDisabled();
  });

  it('links the names of its package\'s other entries and opens them as linked Modals', async () => {
    await renderModal('default', linkingEntry);

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    const su = within(dialog).getByRole('link', { name: 'Little Su' });
    expect(su).toHaveAttribute('href', `/characters/workshop/${workshopEntryUuid(4)}`);
    expect(within(dialog).getByRole('link', { name: 'Sky Sect' }))
      .toHaveAttribute('href', `/lore/workshop/${workshopEntryUuid(5)}`);
    // The character's own names link nothing.
    expect(within(dialog).queryByRole('link', { name: 'Lin' })).not.toBeInTheDocument();

    fireEvent.click(su);
    expect(router.push).toHaveBeenLastCalledWith(`/modal/characters/workshop/${workshopEntryUuid(4)}`, MODAL_NAVIGATION_OPTIONS);
  });

  it('opens a linked Lore entry of its package as a linked Modal', async () => {
    await renderModal('default', linkingEntry);

    fireEvent.click(within(screen.getByRole('dialog', { name: 'Lin' })).getByRole('link', { name: 'Sky Sect' }));
    expect(router.push).toHaveBeenLastCalledWith(`/modal/lore/workshop/${workshopEntryUuid(5)}`, MODAL_NAVIGATION_OPTIONS);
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
    expect(screen.getAllByRole('heading', { name: 'Lin' })).toHaveLength(2);
    expect(within(page).getAllByText('Workshop 1.2.0')).toHaveLength(1);
    // The hero's line repeats the summary, as a builtin hero repeats the identity.
    expect(page.querySelector('.c-character-detail__hero p')).toHaveTextContent('A swordswoman.');
    expect(page.querySelector('.c-facts .c-facts__alias-text')?.textContent).toBe('Little Lin');
    expect(within(page).getByText('Unknown world')).toBeInTheDocument();
    expect(facts(page).map(([label]) => label)).toEqual([
      'Aliases', 'World', 'Faction', 'Realm', 'Gender',
    ]);
    expectProvenance(page, false);
    expect(within(page).getByText('guards')).toBeInTheDocument();
  });

  it('has no applause, share or portrait variants, and no steps without neighbours', async () => {
    await render(<StandaloneCharacterPage entry={entry} />);

    expect(screen.queryByRole('button', { name: /applause/iu })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Share' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Character navigation' })).not.toBeInTheDocument();
  });

  it('steps to its neighbours in the Workshop character index', async () => {
    const suPath = `/characters/workshop/${workshopEntryUuid(4)}`;
    await render(<StandaloneCharacterPage entry={entry} neighbours={{ previous: { name: 'Su', path: suPath }, next: null }} />);

    const navigation = screen.getByRole('navigation', { name: 'Character navigation' });
    expect(within(navigation).getByRole('link', { name: /Su/u })).toHaveAttribute('href', suPath);
    expect(within(navigation).queryAllByRole('link')).toHaveLength(1);
  });

  it('links the names of its package\'s other entries to their pages', async () => {
    await render(<StandaloneCharacterPage entry={linkingEntry} />);

    const page = screen.getByRole('main', { name: 'Lin detail page' });
    expect(within(page).getByRole('link', { name: 'Little Su' }))
      .toHaveAttribute('href', `/characters/workshop/${workshopEntryUuid(4)}`);
    expect(within(page).getByRole('link', { name: 'Sky Sect' }))
      .toHaveAttribute('href', `/lore/workshop/${workshopEntryUuid(5)}`);
  });
});
