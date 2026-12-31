import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { modalMessages as sharedModalMessages } from '@daoyuan/modal/messages';
import { act, cleanup, fireEvent, render as renderElement, screen, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { messages as loreMessages } from '@/features/lore/messages';
import { messages as navigationMessages } from '@/features/lore/navigation-messages';
import { messages as modalMessages } from '@/features/modal/messages';
import { messages as workshopMessages } from '@/shared/workshop/messages';
import { RenderedWorkshopLorePage } from '@/tooling/testing/rendered-entries';
import type { LoreEntrySource } from '@/features/lore/lore-entry';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import type { WikiShare } from '@daoyuan/sharing/domain';
import { TestImageAdapterProvider } from '@/shared/testing/catalog-image-adapter';
import {
  TEMPLATE_PACKAGE_ID,
  workshopEntryUuid,
  workshopImage,
  workshopLore,
} from '@/shared/testing/workshop-datasets';

import { LoreEntryModal } from './LoreEntryModal';

type Catalog = Parameters<typeof translate>[0];
const catalog = <M extends Catalog>(messages: M) => (
  (key: keyof M['en'] & string, parameters?: MessageParameters) => translate(messages, 'en', key, parameters)
);
const tl = catalog(loreMessages);
const tw = catalog(workshopMessages);
const ts = catalog(sharedModalMessages);
const tm = catalog(modalMessages);
const readEntry = ts('readEntry');
const loreEntryNavigation = translate(navigationMessages, 'en', 'loreEntryNavigation');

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

const skySect = workshopLore({
  index: 2,
  title: 'Sky Sect',
  category: 'Factions',
  aliases: ['The Sect'],
  keywords: ['sky sect', 'cloud'],
  summary: 'A sect above the clouds.',
  body: '# Sky Sect\n\nThe sect **floats**.',
  images: [workshopImage('banner', 3)],
});
const source: LoreEntrySource = {
  kind: 'workshop',
  workshop: { packageId: TEMPLATE_PACKAGE_ID, packageTitle: 'Template Characters', document: skySect, packageEntries: [], releases: ['1.2.0'] },
};
const linId = `workshop:${workshopEntryUuid(1)}`;
const cloudCityId = `workshop:${workshopEntryUuid(3)}`;
/** The Sky Sect with the package's other entries, which its body names. */
const linkingSource: LoreEntrySource = {
  kind: 'workshop',
  workshop: {
    ...source.workshop,
    document: { ...skySect, body: 'Lin guards the sect above Cloud City.' },
    packageEntries: [
      { id: linId, kind: 'character', title: 'Lin', aliases: [] },
      { id: cloudCityId, kind: 'lore', title: 'Cloud City', aliases: [], category: 'Places' },
    ],
  },
};
const MODAL_NAVIGATION_OPTIONS = { scroll: false };
const packageListHref = `/vws/lore?package=${encodeURIComponent(TEMPLATE_PACKAGE_ID)}`;
const workshopPageHref = '/workshop/packages/dlc%3Adaoyuan.template_character';

async function render(element: ReactElement, shareLanding?: WikiShare) {
  await act(async () => {
    renderElement(
      <TestImageAdapterProvider>
        <UserPreferencesProvider initialVersion="v55">
          <ModalInteractionProvider initialState={{ shareLanding }}>{element}</ModalInteractionProvider>
        </UserPreferencesProvider>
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

/** The entry's keywords: aliases first, then those that say more than the title and aliases. */
function expectKeywords(container: HTMLElement) {
  const keywords = within(container).getByRole('list', { name: tl('entryKeywordCount', { count: 2 }) });
  expect(within(keywords).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['The Sect', 'cloud']);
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

describe('the Lore Modal of a Workshop Lore entry', () => {
  it('shows the Workshop and category badges, the keys and the body, with the summary in its info', async () => {
    await render(<LoreEntryModal source={source} surface="default" />);

    const dialog = screen.getByRole('dialog', { name: 'Sky Sect' });
    expect(within(dialog).getByText(tw('workshopRelease', { p0: '1.2.0' }))).toBeInTheDocument();
    expect(within(dialog).getByText('Factions')).toBeInTheDocument();
    expectKeywords(dialog);
    expect(within(dialog).queryByText(skySect.summary)).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: readEntry }));
    expect(within(dialog).getAllByRole('heading', { name: 'Sky Sect' })).toHaveLength(2);
    await expectProvenance(dialog, { newTab: false, description: skySect.summary });
    expect(within(dialog).getByText('floats')).toBeInTheDocument();
  });

  it('preserves CommonMark indentation in published entries without template code', async () => {
    const body = '    getvar("地点")\n    # Example';
    const workshop = { ...source.workshop, document: { ...skySect, body } };
    await render(<LoreEntryModal source={{ kind: 'workshop', workshop }} surface="default" />);

    const dialog = screen.getByRole('dialog', { name: 'Sky Sect' });
    fireEvent.click(within(dialog).getByRole('button', { name: readEntry }));
    expect(within(dialog).getByRole('code').textContent).toBe('getvar("地点")\n# Example\n');
  });

  it('shows a recipient the message and passage shared from it, and no other entry\'s', async () => {
    const share = { kind: 'wiki-entry', entryKind: 'lore', entryId: skySect.id, message: 'Look here' } as const;
    await render(<LoreEntryModal source={source} surface="default" share={share} />, share);
    expect(screen.getByText('Look here')).toBeInTheDocument();
    cleanup();

    await render(<LoreEntryModal source={source} surface="default" share={{ ...share, fragment: 'floats' }} />, { ...share, fragment: 'floats' });
    fireEvent.click(screen.getByRole('button', { name: readEntry }));
    expect(screen.getByRole('mark')).toHaveTextContent('floats');
    expect(screen.queryByText('Look here')).not.toBeInTheDocument();
    cleanup();

    await render(<LoreEntryModal source={source} surface="default" share={{ ...share, entryId: cloudCityId }} />, { ...share, entryId: cloudCityId });
    expect(screen.queryByText('Look here')).not.toBeInTheDocument();
  });

  it('closes to the Workshop Lore list without history', async () => {
    await render(<LoreEntryModal source={source} surface="default" />);

    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Sky Sect' }), { key: 'Escape' });
    expect(router.replace).toHaveBeenCalledWith('/vws/lore');
  });

  it('links its Wiki page and opens Wiki and Workshop pages in a new tab from an embed', async () => {
    await render(<LoreEntryModal source={source} surface="embed" />);

    const dialog = screen.getByRole('dialog', { name: 'Sky Sect' });
    expect(within(dialog).getAllByRole('link', { name: tm('openInWiki') })[0])
      .toHaveAttribute('href', `/vws/lore/${workshopEntryUuid(2)}`);
    await expectProvenance(dialog, { newTab: true, description: skySect.summary });
  });

  it('links the names of its package\'s other entries and opens them as linked Modals', async () => {
    await render(<LoreEntryModal source={linkingSource} surface="default" />);

    const dialog = screen.getByRole('dialog', { name: 'Sky Sect' });
    fireEvent.click(within(dialog).getByRole('button', { name: readEntry }));
    expect(within(dialog).getByRole('link', { name: 'Lin' })).toHaveAttribute('href', `/vws/characters/${workshopEntryUuid(1)}`);
    const cloudCity = within(dialog).getByRole('link', { name: 'Cloud City' });
    expect(cloudCity).toHaveAttribute('href', `/vws/lore/${workshopEntryUuid(3)}`);
    fireEvent.click(cloudCity);
    expect(router.push).toHaveBeenLastCalledWith(`/vws/lore/${workshopEntryUuid(3)}`, MODAL_NAVIGATION_OPTIONS);
  });
});

describe('the bar of a Workshop Lore entry on a phone', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('max-width'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined,
    }));
  });

  it('folds the Wiki link and share into one menu beside the info action', async () => {
    await render(<LoreEntryModal source={source} surface="embed" />);
    const dialog = screen.getByRole('dialog', { name: 'Sky Sect' });
    expect(within(dialog).getByRole('button', { name: ts('entryInfo') })).toBeInTheDocument();
    expect(within(dialog).queryByRole('link', { name: tm('openInWiki') })).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: tm('moreActions') }));

    expect(within(dialog).getByRole('link', { name: tm('openInWiki') })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: tm('share') }));
    expect(within(dialog).getByRole('button', { name: tm('moreActions') })).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows share itself when it is the only further action', async () => {
    await render(<LoreEntryModal source={source} surface="default" />);
    const dialog = screen.getByRole('dialog', { name: 'Sky Sect' });
    expect(within(dialog).getByRole('button', { name: tm('share') })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: tm('moreActions') })).not.toBeInTheDocument();
  });
});

describe('the package of a Workshop Lore entry', () => {
  it('shows its cover in the entry info', async () => {
    const packageCover = { url: 'https://images.example/cover.webp', blurDataURL: 'data:image/webp;base64,AAAA' };
    await render(<LoreEntryModal source={{ ...source, workshop: { ...source.workshop, packageCover } }} surface="default" />);
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Sky Sect' })).getByRole('button', { name: ts('entryInfo') }));

    const work = factValue(screen.getByRole('dialog', { name: ts('entryInfo') }), ts('entryWork'));
    expect(within(work).getByAltText('')).toHaveAttribute('src', expect.stringContaining('cover.webp'));
  });
});

describe('the Lore entry page of a Workshop Lore entry', () => {
  it('shows its summary, badges, facts and body once, with no steps between entries', async () => {
    await render(<RenderedWorkshopLorePage workshop={source.workshop} />);

    expect(screen.getAllByRole('heading', { name: 'Sky Sect' })).toHaveLength(2);
    expect(screen.getByRole('heading', { level: 1, name: 'Sky Sect' })).toBeInTheDocument();
    // The summary is a fact of the grid alone; the hero names no line.
    const summary = factValue(document.body, ts('entryDescription'));
    expect(screen.getAllByText('A sect above the clouds.').every((line) => summary.contains(line))).toBe(true);
    expect(screen.getAllByText(tw('workshopRelease', { p0: '1.2.0' }))).toHaveLength(1);
    expect(screen.getAllByText('Factions')).toHaveLength(1);
    expectKeywords(document.body);
    expect(factLabels(document.body)).toEqual([ts('entryDescription')]);
    await expectProvenance(document.body, { newTab: false, description: null });
    expect(screen.getByText('floats')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: loreEntryNavigation })).not.toBeInTheDocument();
  });

  it('steps to its neighbours in its category of the Workshop Lore list', async () => {
    const cloudCity = { id: cloudCityId, packageId: TEMPLATE_PACKAGE_ID, category: 'Factions', title: 'Cloud City', keys: [] };
    await render(<RenderedWorkshopLorePage workshop={source.workshop} nextEntry={cloudCity} />);

    const navigation = screen.getByRole('navigation', { name: loreEntryNavigation });
    expect(within(navigation).getByRole('link', { name: /Cloud City/u }))
      .toHaveAttribute('href', `/vws/lore/${workshopEntryUuid(3)}`);
    expect(within(navigation).queryAllByRole('link')).toHaveLength(1);
  });

  it('links the names of its package\'s other entries to their pages', async () => {
    await render(<RenderedWorkshopLorePage workshop={linkingSource.workshop} />);

    expect(screen.getByRole('link', { name: 'Lin' })).toHaveAttribute('href', `/vws/characters/${workshopEntryUuid(1)}`);
    expect(screen.getByRole('link', { name: 'Cloud City' })).toHaveAttribute('href', `/vws/lore/${workshopEntryUuid(3)}`);
  });
});
