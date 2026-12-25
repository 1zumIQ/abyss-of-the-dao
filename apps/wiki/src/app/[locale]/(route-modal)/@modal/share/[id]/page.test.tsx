import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provider } from '@/tooling/testing/render-with-providers';
import { screen, waitFor } from '@testing-library/react';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { ToastProvider } from '@daoyuan/ui/toast';
import { renderWithProviders } from '@/tooling/testing/render-with-providers';
import { TEMPLATE_PACKAGE_ID, workshopLore } from '@/shared/testing/workshop-datasets';
import ShareIdModalPage from './page';
import type { ReadyShareLanding, ShareLandingResult } from '@/platform/sharing/landing';
import { encodeFavoriteListPreference, encodeVersionPreference } from '@/features/preferences/preference-storage-codecs';
import { FAVORITES_STORAGE_KEY, VERSION_STORAGE_KEY } from '@/features/preferences/preferences';

const mockResolveCachedShortShareLanding = vi.hoisted(() => vi.fn());
const pushMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), back: vi.fn() }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });

vi.mock('@/platform/sharing/landing', async () => {
  const actual = await vi.importActual<typeof import('@/platform/sharing/landing')>(
    '@/platform/sharing/landing',
  );
  return {
    ...actual,
    resolveCachedShortShareLanding: (...args: unknown[]) => mockResolveCachedShortShareLanding(...args),
  };
});

const readyResult = {
  kind: 'ready',
  backgroundVersion: 'v51',
  modalClosePath: '/v51',
  description: '玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。',
  ogImagePath: '/api/og?share=frag123xyz',
  shareLanding: {
    kind: 'character',
    name: '林若悠',
    version: 'v49',
    rev: 2,
    message: '这段很关键',
    fragment: '功法/能力：空明幻体',
  },
} satisfies ReadyShareLanding;

const skySect = workshopLore({ index: 2, title: 'Sky Sect', category: 'Factions', summary: 'A sect above the clouds.', body: 'The sect floats.' });
const entryResult = {
  kind: 'entry',
  backgroundVersion: 'v51',
  modalClosePath: '/v51',
  ogImagePath: '/api/og?share=entry12345',
  shareLanding: { kind: 'wiki-entry', entryKind: 'lore', entryId: skySect.id, message: 'Look here' },
  entry: {
    workshopPackage: { packageId: TEMPLATE_PACKAGE_ID, title: 'Template Characters' },
    document: skySect,
    packageEntries: [],
    citedEntries: [],
    releases: ['1.2.0'],
  },
} as unknown as ShareLandingResult;

function renderShareModal(node: React.ReactNode) {
  return renderWithProviders(node, {
    providers: [
      provider(ToastProvider),
      provider(UserPreferencesProvider, { initialVersion: 'v51' }),
      provider(ModalInteractionProvider),
    ],
  });
}

async function waitForPreferenceHydration() {
  await waitFor(() => {
    expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(encodeFavoriteListPreference([]));
    expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(encodeVersionPreference('v51'));
  });
}

describe('/(route-modal)/@modal/share/[id] page', () => {
  beforeEach(() => {
    mockResolveCachedShortShareLanding.mockReset();
    pushMock.mockClear();
    window.history.replaceState({}, '', '/share/frag123xyz');
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('renders the stored short-share modal without expanding the share payload into the URL', async () => {
    mockResolveCachedShortShareLanding.mockResolvedValueOnce(readyResult);

    renderShareModal(await ShareIdModalPage({
      params: Promise.resolve({ id: 'frag123xyz' }),
    }));
    await waitForPreferenceHydration();

    expect(mockResolveCachedShortShareLanding).toHaveBeenCalledWith('frag123xyz');
    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
    expect(window.location.href).toContain('/share/frag123xyz');
    expect(window.location.href).not.toContain('fragment=');
    expect(window.location.href).not.toContain('message=');
  });

  it('opens a shared Workshop entry with its sharer\'s message', async () => {
    mockResolveCachedShortShareLanding.mockResolvedValueOnce(entryResult);

    renderShareModal(await ShareIdModalPage({ params: Promise.resolve({ id: 'entry12345' }) }));
    await waitForPreferenceHydration();

    expect(await screen.findByRole('dialog', { name: 'Sky Sect' })).toHaveTextContent('Look here');
  });

  it('renders the short-share modal without runtime image probing', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected runtime image probe'));
    mockResolveCachedShortShareLanding.mockResolvedValueOnce(readyResult);

    try {
      renderShareModal(await ShareIdModalPage({
        params: Promise.resolve({ id: 'frag123xyz' }),
      }));
      await waitForPreferenceHydration();

      await screen.findByRole('dialog', { name: '林若悠' });
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('renders nothing when the short share is expired', async () => {
    mockResolveCachedShortShareLanding.mockResolvedValueOnce({
      kind: 'expired',
      backgroundVersion: 'v51',
      modalClosePath: '/v51',
      ogImagePath: '/api/og?expired=1',
    } satisfies ShareLandingResult);

    const { container } = renderShareModal(await ShareIdModalPage({
      params: Promise.resolve({ id: 'expired1' }),
    }));
    await waitForPreferenceHydration();

    expect(container).toBeEmptyDOMElement();
  });
});
