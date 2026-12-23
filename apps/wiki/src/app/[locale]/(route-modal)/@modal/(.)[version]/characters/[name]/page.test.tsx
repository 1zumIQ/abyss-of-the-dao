import { translate } from '@daoyuan/i18n/core';
import { render, screen } from '@testing-library/react';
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

vi.mock('@/app/composition/workshop-entry-route', () => ({
  WorkshopEntryModal: async ({ params, kind }: { params: Promise<{ entryId: string }>; kind: string }) => (
    <p>{`${kind} ${(await params).entryId}`}</p>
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

  it('opens a canonical character as a Modal that loads its catalog assets', async () => {
    // The network is the boundary: the assets stay in flight, so the Modal shows its loading state.
    const fetchMock = vi.fn(() => new Promise<Response>(() => undefined));
    vi.stubGlobal('fetch', fetchMock);
    renderModalRoute(await InterceptedCharacterPage({ params: Promise.resolve({ version: 'v51', name: '林若悠' }) }));

    expect(await screen.findByRole('dialog', { name: '林若悠' })).toHaveAttribute('aria-busy', 'true');
    const requested = fetchMock.mock.calls.map(([pathname]) => String(pathname));
    expect(requested).toEqual(expect.arrayContaining([
      expect.stringMatching(/^\/api\/v1\/catalog\/modal\/builtin-characters\/v51\//u),
      expect.stringMatching(/^\/api\/v1\/catalog\/modal\/links\/[a-f0-9]{64}\/v51\./u),
    ]));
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
