import { translate } from '@daoyuan/i18n/core';
import { render, screen, within } from '@testing-library/react';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { messages as modalMessages } from '@/features/modal/messages';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';

import InterceptedCharacterPage from './page';

// Alias redirects and not-found names are shared with the standalone and embed routes: see character-detail-routes.test.tsx.

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

// An unregistered version keeps its 404 out of the response cache.
vi.mock('next/cache', () => ({ cacheLife: vi.fn() }));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  notFound: () => notFoundMock(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });
vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
}));

vi.mock('@/app/composition/workshop-character-route', () => ({
  WorkshopCharacterModal: async ({ params }: { params: Promise<{ entryId: string }> }) => (
    <p>{`character ${(await params).entryId}`}</p>
  ),
}));

function renderModalRoute(route: ReactNode) {
  return render(
    <NuqsAdapter>
      <UserPreferencesProvider initialVersion="v51">
        <ModalInteractionProvider>{route}</ModalInteractionProvider>
      </UserPreferencesProvider>
    </NuqsAdapter>,
  );
}

describe('intercepted character modal route', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens a canonical character as a Modal complete in its response', async () => {
    const fetchMock = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal('fetch', fetchMock);
    renderModalRoute(await InterceptedCharacterPage({ params: Promise.resolve({ version: 'v51', name: '林若悠' }) }));

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    expect(dialog).not.toHaveAttribute('aria-busy');
    // The body and its term links arrive with the route, and nothing of the catalog is requested after it.
    expect(within(dialog).getAllByRole('link').map((link) => link.getAttribute('href')))
      .toContainEqual(expect.stringMatching(/^\/v51\/(?:characters|lore)\//u));
    expect(fetchMock.mock.calls.flat().map(String).filter((path) => path.includes('/catalog/'))).toEqual([]);
  });

  it('renders a missing-in-version modal instead of 404 when the character exists in other versions', async () => {
    renderModalRoute(await InterceptedCharacterPage({ params: Promise.resolve({ version: 'v49', name: '璃宫花火' }) }));

    expect(notFoundMock).not.toHaveBeenCalled();
    expect(await screen.findByRole('dialog', { name: '璃宫花火' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: translate(modalMessages, 'en', 'detailVersion') })).toHaveTextContent('4.9');
  });

  it('opens a Workshop entry when the source is the Workshop', async () => {
    const entryId = '01a04d3f-43fe-73fc-bd69-390b062cee25';
    render(await InterceptedCharacterPage({ params: Promise.resolve({ version: 'vws', name: entryId }) }));

    expect(screen.getByText(`character ${entryId}`)).toBeInTheDocument();
  });
});
