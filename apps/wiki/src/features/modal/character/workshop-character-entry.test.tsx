import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { MOBILE_MODAL_QUERY } from '@daoyuan/modal/layout';
import { modalMessages as sharedModalMessages } from '@daoyuan/modal/messages';
import type { WikiShare } from '@daoyuan/sharing/domain';
import { act, fireEvent, render as renderElement, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { messages as pageMessages } from '@/app/[locale]/[version]/characters/[name]/_components/messages';
import { StandaloneCharacterPage } from '@/app/[locale]/[version]/characters/[name]/_components/StandaloneCharacterPage';
import { messages as modalMessages } from '@/features/modal/messages';
import { messages as preferenceMessages } from '@/features/preferences/messages';
import { messages as characterMessages } from '@/shared/character/messages';
import { messages as workshopMessages } from '@/shared/workshop/messages';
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

type Catalog = Parameters<typeof translate>[0];
const catalog = <M extends Catalog>(messages: M) => (
  (key: keyof M['en'] & string, parameters?: MessageParameters) => translate(messages, 'en', key, parameters)
);
const tc = catalog(characterMessages);
const tm = catalog(modalMessages);
const tp = catalog(pageMessages);
const tw = catalog(workshopMessages);
const ts = catalog(sharedModalMessages);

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
const packageListHref = `/vws/characters?package=${encodeURIComponent(TEMPLATE_PACKAGE_ID)}`;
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

/** The labels the container's facts show, in order. */
function factLabels(container: HTMLElement) {
  return within(container).queryAllByRole('term').map((term) => term.textContent);
}

/** The value a fact's label names. */
function factValue(container: HTMLElement, label: string) {
  const index = factLabels(container).indexOf(label);
  return within(container).getAllByRole('definition')[index]!;
}

/**
 * The provenance is no part of the facts: the entry's info action opens it,
 * in a popover outside the container. A Modal keeps the description there
 * too; a page shows it itself.
 */
async function expectProvenance(container: HTMLElement, { newTab, description }: { newTab: boolean; description: string | null }) {
  expect(factLabels(container)).not.toContain(ts('entryWork'));
  await act(async () => { fireEvent.click(within(container).getByRole('button', { name: ts('entryInfo') })); });
  const info = screen.getByRole('dialog', { name: ts('entryInfo') });
  expect(factLabels(info)).toEqual([...(description ? [ts('entryDescription')] : []), ts('entryWork'), ts('entryRelease')]);
  if (description) expect(factValue(info, ts('entryDescription'))).toHaveTextContent(description);
  expect(factValue(info, ts('entryWork'))).toHaveTextContent('Template Characters');
  expect(factValue(info, ts('entryRelease'))).toHaveTextContent('1.2.0');
  const packageLink = within(info).getByRole('link', { name: 'Template Characters' });
  const workshopLink = within(info).getByRole('link', { name: tw('openInWorkshop') });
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
    shareLanding?: WikiShare,
  ) {
    return render(
      <ModalInteractionProvider initialState={{ variant: 'gallery', characterSequenceEntries, resolveRoute: resolveRootSlotModalRoute, shareLanding }}>
        <CharacterModalShell entry={shownEntry} surface={surface} />
      </ModalInteractionProvider>,
    );
  }

  it('shows the builtin facts alone in the grid and the provenance below it, in the builtin layout', async () => {
    await renderModal();

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    // One release has a document: its version is a tag, with nothing to choose.
    expect(within(dialog).getByText(tw('workshopRelease', { p0: '1.2.0' }))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tw('packageRelease') })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tm('detailVersion') })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: tc('copyAlias', { p0: 'Little Lin' }) })).toBeInTheDocument();
    expect(factLabels(dialog)).toEqual([tc('aliases'), tc('world'), tc('affiliation'), tc('realm'), tc('gender')]);
    expect(factValue(dialog, tc('world'))).toHaveTextContent('未知');
    expect(factValue(dialog, tc('affiliation'))).toHaveTextContent('Sky Sect');
    expect(factValue(dialog, tc('realm'))).toHaveTextContent('Golden Core');
    expect(factValue(dialog, tc('gender'))).toHaveTextContent('女');
    await expectProvenance(dialog, { newTab: false, description: lin.summary });
    // The published body keeps its own heading, even when it repeats the entry title.
    expect(within(dialog).getAllByRole('heading', { name: 'Lin' })).toHaveLength(2);
    expect(within(dialog).getByText('guards')).toBeInTheDocument();
  });

  it('has no applause or portrait variants', async () => {
    await renderModal();

    expect(screen.queryByRole('button', { name: /applause/iu })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    // An image themed `female` is one of the authored images, not a variant the URL names.
    expect(window.location.search).toBe('');
  });

  it('links a Workshop world to its gallery filter', async () => {
    const world = '魔界';
    await renderModal('default', {
      kind: 'workshop',
      workshop: { ...entry.workshop, document: { ...lin, facets: { ...lin.facets, world } } },
    });

    expect(screen.getByRole('link', { name: tc('filterGallery', { p0: world }) })).toHaveAttribute(
      'href', `/vws/characters?${new URLSearchParams({ world }).toString()}`,
    );
  });

  it('stores its favorite under its Wiki entry ID and closes to the Workshop gallery', async () => {
    await renderModal();

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: translate(preferenceMessages, 'en', 'favoriteCharacter', { p0: 'Lin' }) }));
    });
    expect(lin.id).toBe(`workshop:${workshopEntryUuid(1)}`);
    expect(JSON.parse(window.localStorage.getItem(FAVORITES_STORAGE_KEY)!).data).toEqual([lin.id]);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(router.replace).toHaveBeenCalledWith('/vws/characters');
  });

  it('switches between the releases of its package that have a document, in place', async () => {
    const user = userEvent.setup();
    const earlier = {
      ...lin,
      body: 'Lin as release 1.1.0 had her.',
      sources: [{ ...lin.sources[0]!, version: '1.1.0' }],
    };
    let finishRead!: (response: Response) => void;
    const fetchEdition = vi.fn(() => new Promise<Response>((resolve) => { finishRead = resolve; }));
    vi.stubGlobal('fetch', fetchEdition);
    await renderModal(
      'default',
      { kind: 'workshop', workshop: { ...entry.workshop, releases: ['1.2.0', '1.1.0'] } },
      [],
      { kind: 'wiki-entry', entryKind: 'character', entryId: lin.id, message: 'Look at her now' },
    );

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    expect(within(dialog).getByText('Look at her now')).toBeInTheDocument();
    const trigger = within(dialog).getByRole('button', { name: tw('packageRelease') });
    expect(trigger).toHaveTextContent(tw('workshopRelease', { p0: '1.2.0' }));
    await user.click(trigger);
    const [latest, earlierRelease, ...rest] = await screen.findAllByRole('menuitemradio');
    expect(latest).toHaveTextContent('1.2.0');
    expect(latest).toHaveTextContent(tw('latestRelease'));
    expect(earlierRelease).toHaveTextContent('1.1.0');
    expect(rest).toEqual([]);
    await user.click(screen.getByRole('menuitemradio', { name: '1.1.0' }));

    // Reselecting an edition while it loads joins the original read.
    await user.click(trigger);
    await user.click(await screen.findByRole('menuitemradio', { name: '1.2.0' }));
    await user.click(trigger);
    await user.click(await screen.findByRole('menuitemradio', { name: '1.1.0' }));
    expect(fetchEdition).toHaveBeenCalledTimes(1);
    await act(async () => finishRead(Response.json({ document: earlier })));

    expect(await within(dialog).findByText('Lin as release 1.1.0 had her.')).toBeInTheDocument();
    // A link would open the newest release, so an earlier one offers none and shows no sharer's words about it.
    expect(within(dialog).queryByRole('button', { name: tm('share') })).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Look at her now')).not.toBeInTheDocument();
    expect(fetchEdition).toHaveBeenCalledWith(
      `/api/v1/workshop-entries/character/${workshopEntryUuid(1)}/releases/1.1.0`, expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(within(dialog).getByRole('button', { name: tw('packageRelease') })).toHaveTextContent(tw('workshopRelease', { p0: '1.1.0' }));
    // The route stays the entry's: the release is the Modal's own state.
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();

    // The newest release is the document the route gave: no second read.
    await user.click(within(dialog).getByRole('button', { name: tw('packageRelease') }));
    await user.click(await screen.findByRole('menuitemradio', { name: '1.2.0' }));
    expect(within(dialog).getByText('guards')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: tm('share') })).toBeInTheDocument();
    expect(within(dialog).getByText('Look at her now')).toBeInTheDocument();
    expect(fetchEdition).toHaveBeenCalledTimes(1);
  });

  it('keeps the release it shows after a failed read and lets the user retry', async () => {
    const user = userEvent.setup();
    const earlier = workshopCharacter({ index: 1, title: 'Lin', body: 'First edition', version: '1.1.0' });
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ document: earlier })));
    await renderModal('default', { kind: 'workshop', workshop: { ...entry.workshop, releases: ['1.2.0', '1.1.0'] } });

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    await user.click(within(dialog).getByRole('button', { name: tw('packageRelease') }));
    await user.click(await screen.findByRole('menuitemradio', { name: '1.1.0' }));

    await vi.waitFor(() => expect(within(dialog).getByRole('button', { name: tw('packageRelease') })).not.toHaveAttribute('aria-busy'));
    expect(within(dialog).getByRole('button', { name: tw('packageRelease') })).toHaveTextContent(tw('workshopRelease', { p0: '1.2.0' }));
    expect(within(dialog).getByText('guards')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: tw('packageRelease') }));
    await user.click(await screen.findByRole('menuitemradio', { name: '1.1.0' }));
    expect(await within(dialog).findByText(earlier.body)).toBeInTheDocument();
  });

  it('steps through the Workshop gallery\'s filtered characters', async () => {
    await renderModal('default', entry, [{ workshopEntryId: suId }, { workshopEntryId: lin.id }]);

    fireEvent.click(screen.getByRole('button', { name: tm('nextCharacterButton') }));
    expect(router.replace).toHaveBeenLastCalledWith(`/modal/vws/characters/${workshopEntryUuid(4)}`, MODAL_NAVIGATION_OPTIONS);
    fireEvent.click(screen.getByRole('button', { name: tm('previousCharacterButton') }));
    expect(router.replace).toHaveBeenLastCalledWith(`/modal/vws/characters/${workshopEntryUuid(4)}`, MODAL_NAVIGATION_OPTIONS);
  });

  it('leaves its steps disabled without a sequence, as a builtin character does', async () => {
    await renderModal();

    expect(screen.getByRole('button', { name: tm('previousCharacterButton') })).toBeDisabled();
    expect(screen.getByRole('button', { name: tm('nextCharacterButton') })).toBeDisabled();
  });

  it('links the names of its package\'s other entries and opens them as linked Modals', async () => {
    await renderModal('default', linkingEntry);

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    const su = within(dialog).getByRole('link', { name: 'Little Su' });
    expect(su).toHaveAttribute('href', `/vws/characters/${workshopEntryUuid(4)}`);
    expect(within(dialog).getByRole('link', { name: 'Sky Sect' }))
      .toHaveAttribute('href', `/vws/lore/${workshopEntryUuid(5)}`);
    // The character's own names link nothing.
    expect(within(dialog).queryByRole('link', { name: 'Lin' })).not.toBeInTheDocument();

    fireEvent.click(su);
    expect(router.push).toHaveBeenLastCalledWith(`/modal/vws/characters/${workshopEntryUuid(4)}`, MODAL_NAVIGATION_OPTIONS);
  });

  it('opens a linked Lore entry of its package as a linked Modal', async () => {
    await renderModal('default', linkingEntry);

    fireEvent.click(within(screen.getByRole('dialog', { name: 'Lin' })).getByRole('link', { name: 'Sky Sect' }));
    expect(router.push).toHaveBeenLastCalledWith(`/modal/vws/lore/${workshopEntryUuid(5)}`, MODAL_NAVIGATION_OPTIONS);
  });

  it('links its Wiki page and opens Wiki and Workshop pages in a new tab from an embed', async () => {
    await renderModal('embed');

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    expect(within(dialog).getAllByRole('link', { name: tm('openInWiki') })[0])
      .toHaveAttribute('href', `/vws/characters/${workshopEntryUuid(1)}`);
    await expectProvenance(dialog, { newTab: true, description: lin.summary });
  });

  it('keeps its info beside the menu of further actions on a phone', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === MOBILE_MODAL_QUERY, media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
    }));
    await renderModal('embed');

    const dialog = screen.getByRole('dialog', { name: 'Lin' });
    expect(within(dialog).getByRole('button', { name: ts('entryInfo') })).toBeInTheDocument();
    expect(within(dialog).queryByRole('link', { name: tm('openInWiki') })).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: tm('moreActions') }));
    expect(within(dialog).getByRole('link', { name: tm('openInWiki') })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: tm('share') })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: translate(preferenceMessages, 'en', 'favoriteCharacter', { p0: 'Lin' }) })).toBeInTheDocument();
  });
});

describe('the character page of a Workshop character', () => {
  it('shows the Workshop badge, the summary, the facts and the provenance once', async () => {
    await render(<StandaloneCharacterPage entry={entry} />);

    const page = screen.getByRole('main', { name: tp('characterDetailPage', { p0: 'Lin' }) });
    expect(screen.getByRole('heading', { level: 1, name: 'Lin' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Lin' })).toHaveLength(2);
    expect(within(page).getAllByText(tw('workshopRelease', { p0: '1.2.0' }))).toHaveLength(1);
    // The hero's line under the name repeats the summary, as a builtin hero repeats the identity.
    expect(within(screen.getByRole('region', { name: 'Lin' })).getByText('A swordswoman.')).toBeInTheDocument();
    expect(within(page).getByRole('button', { name: tc('copyAlias', { p0: 'Little Lin' }) })).toBeInTheDocument();
    expect(within(page).getByText(tp('unknownWorld'))).toBeInTheDocument();
    expect(factLabels(page)).toEqual([tc('aliases'), tc('world'), tc('affiliation'), tc('realm'), tc('gender')]);
    await expectProvenance(page, { newTab: false, description: null });
    expect(within(page).getByText('guards')).toBeInTheDocument();
  });

  it('has no applause or portrait variants, and no steps without neighbours', async () => {
    await render(<StandaloneCharacterPage entry={entry} />);

    // Applause speaks @daoyuan/applause's unexported copy.
    expect(screen.queryByRole('button', { name: /applause/iu })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: tp('characterNavigation') })).not.toBeInTheDocument();
  });

  it('steps to its neighbours in the Workshop character index', async () => {
    const suPath = `/vws/characters/${workshopEntryUuid(4)}`;
    await render(<StandaloneCharacterPage entry={entry} neighbours={{ previous: { name: 'Su', path: suPath }, next: null }} />);

    const navigation = screen.getByRole('navigation', { name: tp('characterNavigation') });
    expect(within(navigation).getByRole('link', { name: /Su/u })).toHaveAttribute('href', suPath);
    expect(within(navigation).queryAllByRole('link')).toHaveLength(1);
  });

  it('links the names of its package\'s other entries to their pages', async () => {
    await render(<StandaloneCharacterPage entry={linkingEntry} />);

    const page = screen.getByRole('main', { name: tp('characterDetailPage', { p0: 'Lin' }) });
    expect(within(page).getByRole('link', { name: 'Little Su' }))
      .toHaveAttribute('href', `/vws/characters/${workshopEntryUuid(4)}`);
    expect(within(page).getByRole('link', { name: 'Sky Sect' }))
      .toHaveAttribute('href', `/vws/lore/${workshopEntryUuid(5)}`);
  });
});
