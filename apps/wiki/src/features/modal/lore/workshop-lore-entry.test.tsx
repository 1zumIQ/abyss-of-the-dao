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
  workshop: { packageId: TEMPLATE_PACKAGE_ID, packageTitle: 'Template Characters', document: skySect },
};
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

/** Labels and values of the entry's facts grid. */
function facts(container: ParentNode): Array<[string, string]> {
  const grid = container.querySelector('dl.c-lore-info-grid')!;
  return [...grid.querySelectorAll(':scope > div')].map((fact) => [
    fact.querySelector('dt')!.textContent!,
    fact.querySelector('dd')!.textContent!.trim(),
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

/** Aliases first, then the keywords that say more than the title and aliases. */
const EXPECTED_FACTS = [
  ['Keywords', 'The Sect、cloud'],
  ['Package', 'Template Characters'],
  ['Source release', '1.2.0'],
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
    expect(dialog).toHaveClass('c-lore-modal');
    const badges = within(dialog).getByLabelText('Entry properties');
    expect([...badges.children].map((badge) => badge.textContent)).toEqual(['Workshop', 'Factions']);
    expect(facts(dialog)).toEqual(EXPECTED_FACTS);
    expectProvenance(dialog, false);
    expect(within(dialog).getAllByRole('heading', { name: 'Sky Sect' })).toHaveLength(1);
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
});

describe('the Lore entry page of a Workshop Lore entry', () => {
  it('shows its summary, badges, facts and body once, with no steps between entries', async () => {
    await render(<LoreEntryPage source={source} />);

    expect(screen.getAllByRole('heading', { name: 'Sky Sect' })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1, name: 'Sky Sect' })).toBeInTheDocument();
    expect(screen.getByText('A sect above the clouds.')).toBeInTheDocument();
    expect(screen.getAllByText('Workshop')).toHaveLength(1);
    expect(screen.getAllByText('Factions')).toHaveLength(1);
    expect(facts(document)).toEqual(EXPECTED_FACTS);
    expectProvenance(document.body, false);
    expect(screen.getByText('floats')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Lore entry navigation' })).not.toBeInTheDocument();
  });
});
