import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render as renderElement, screen, within } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { LoreEntryPage } from '@/features/lore/LoreEntryPage';
import type { LoreEntrySource } from '@/features/lore/lore-source';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { TestImageAdapterProvider } from '@/shared/testing/catalog-image-adapter';
import {
  TEMPLATE_PACKAGE_ID,
  workshopEntryUuid,
  workshopImage,
  workshopLore,
} from '@/shared/testing/workshop-datasets';

import { LoreModalShell } from './LoreModalShell';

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
const packageListHref = `/lore/workshop?package=${encodeURIComponent(TEMPLATE_PACKAGE_ID)}`;
const workshopPageHref = '/workshop/packages/dlc%3Adaoyuan.template_character';

async function render(element: ReactElement) {
  await act(async () => {
    renderElement(
      <TestImageAdapterProvider>
        <UserPreferencesProvider initialVersion="v55">
          <ModalInteractionProvider>{element}</ModalInteractionProvider>
        </UserPreferencesProvider>
      </TestImageAdapterProvider>,
    );
    await Promise.resolve();
  });
}

/**
 * The entry's facts: its keyword set, read as its tokens, then the summary
 * fact; a collapsible value is read without its measurement copy.
 */
function facts(container: ParentNode): Array<[string, string]> {
  // The page draws its facts as one block; the Modal sets its keyword set and summary under its header.
  const keywords = [...container.querySelectorAll('.c-lore-keys__key, .c-lore__key')].map((key) => key.textContent!.trim());
  const summary = [...container.querySelectorAll('.c-lore-facts dl > div, dl.c-lore__summary > div')].map((fact): [string, string] => [
    fact.querySelector('dt')!.textContent!,
    (fact.querySelector('.c-collapsible-text__value') ?? fact.querySelector('dd')!).textContent!.trim(),
  ]);
  return [['Keywords', keywords.join('、')], ...summary];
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

/** Aliases first, then the keywords that say more than the title and aliases, then the summary. */
const EXPECTED_FACTS = [
  ['Keywords', 'The Sect、cloud'],
  ['Summary', 'A sect above the clouds.'],
];

beforeEach(() => {
  for (const mock of Object.values(router)) mock.mockReset();
  window.localStorage.clear();
  window.sessionStorage.clear();
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('the Lore Modal of a Workshop Lore entry', () => {
  it('shows the Workshop and category badges, the keys, the provenance and the body', async () => {
    await render(<LoreModalShell source={source} surface="default" />);

    const dialog = screen.getByRole('dialog', { name: 'Sky Sect' });
    expect(dialog).toHaveClass('c-lore');
    const badges = [...dialog.querySelector('.c-lore__title-row')!.children].filter((badge) => badge.tagName !== 'H2');
    expect(badges.map((badge) => badge.textContent)).toEqual(['Workshop 1.2.0', 'Factions']);
    expect(facts(dialog)).toEqual(EXPECTED_FACTS);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Read entry' }));
    expect(within(dialog).getAllByRole('heading', { name: 'Sky Sect' })).toHaveLength(2);
    expectProvenance(dialog, false);
    expect(within(dialog).getByText('floats')).toBeInTheDocument();
  });

  it('closes to the Workshop Lore list without history', async () => {
    await render(<LoreModalShell source={source} surface="default" />);

    fireEvent.keyDown(screen.getByRole('dialog', { name: 'Sky Sect' }), { key: 'Escape' });
    expect(router.replace).toHaveBeenCalledWith('/lore/workshop');
  });

  it('links its Wiki page and opens Wiki and Workshop pages in a new tab from an embed', async () => {
    await render(<LoreModalShell source={source} surface="embed" />);

    const dialog = screen.getByRole('dialog', { name: 'Sky Sect' });
    expect(within(dialog).getAllByRole('link', { name: 'Open in Daoyuan WIKI' })[0])
      .toHaveAttribute('href', `/lore/workshop/${workshopEntryUuid(2)}`);
    expectProvenance(dialog, true);
  });

  it('links the names of its package\'s other entries and opens them as linked Modals', async () => {
    await render(<LoreModalShell source={linkingSource} surface="default" />);

    const dialog = screen.getByRole('dialog', { name: 'Sky Sect' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Read entry' }));
    expect(within(dialog).getByRole('link', { name: 'Lin' })).toHaveAttribute('href', `/characters/workshop/${workshopEntryUuid(1)}`);
    const cloudCity = within(dialog).getByRole('link', { name: 'Cloud City' });
    expect(cloudCity).toHaveAttribute('href', `/lore/workshop/${workshopEntryUuid(3)}`);
    fireEvent.click(cloudCity);
    expect(router.push).toHaveBeenLastCalledWith(`/lore/workshop/${workshopEntryUuid(3)}`, MODAL_NAVIGATION_OPTIONS);
  });
});

describe('the Lore entry page of a Workshop Lore entry', () => {
  it('shows its summary, badges, facts and body once, with no steps between entries', async () => {
    await render(<LoreEntryPage source={source} />);

    expect(screen.getAllByRole('heading', { name: 'Sky Sect' })).toHaveLength(2);
    expect(screen.getByRole('heading', { level: 1, name: 'Sky Sect' })).toBeInTheDocument();
    // The summary is a fact of the grid alone; the hero names no line.
    expect(document.querySelector('.c-character-detail__hero p')).toBeNull();
    expect(screen.getAllByText('Workshop 1.2.0')).toHaveLength(1);
    expect(screen.getAllByText('Factions')).toHaveLength(1);
    expect(facts(document)).toEqual(EXPECTED_FACTS);
    expectProvenance(document.body, false);
    expect(screen.getByText('floats')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Lore entry navigation' })).not.toBeInTheDocument();
  });

  it('steps to its neighbours in its category of the Workshop Lore list', async () => {
    const cloudCity = { id: cloudCityId, packageId: TEMPLATE_PACKAGE_ID, category: 'Factions', title: 'Cloud City', keys: [] };
    await render(<LoreEntryPage source={source} previousEntry={null} nextEntry={cloudCity} />);

    const navigation = screen.getByRole('navigation', { name: 'Lore entry navigation' });
    expect(within(navigation).getByRole('link', { name: /Cloud City/u }))
      .toHaveAttribute('href', `/lore/workshop/${workshopEntryUuid(3)}`);
    expect(within(navigation).queryAllByRole('link')).toHaveLength(1);
  });

  it('links the names of its package\'s other entries to their pages', async () => {
    await render(<LoreEntryPage source={linkingSource} />);

    expect(screen.getByRole('link', { name: 'Lin' })).toHaveAttribute('href', `/characters/workshop/${workshopEntryUuid(1)}`);
    expect(screen.getByRole('link', { name: 'Cloud City' })).toHaveAttribute('href', `/lore/workshop/${workshopEntryUuid(3)}`);
  });
});
