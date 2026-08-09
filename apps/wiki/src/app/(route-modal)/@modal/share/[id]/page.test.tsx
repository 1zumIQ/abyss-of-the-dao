import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provider } from '@/tooling/testing/render-with-providers';
import { screen, waitFor } from '@testing-library/react';
import { ModalInteractionProvider } from '@/modules/catalog/modal/client';
import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import { ToastProvider } from '@/shared/ui';
import { renderWithProviders } from '@/tooling/testing/render-with-providers';
import ShareIdModalPage from './page';
import type { ReadyShareLanding, ShareLandingResult } from '@/modules/catalog/sharing/server';
import {
  encodeFavoriteListPreference,
  encodeVersionPreference,
  FAVORITES_STORAGE_KEY,
  VERSION_STORAGE_KEY,
} from '@/modules/catalog/preferences/domain';

const mockResolveCachedShortShareLanding = vi.hoisted(() => vi.fn());
const pushMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  useRouter: () => ({ push: pushMock, replace: vi.fn(), back: vi.fn() }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });

vi.mock('@/modules/catalog/sharing/server', async () => {
  const actual = await vi.importActual<typeof import('@/modules/catalog/sharing/server')>(
    '@/modules/catalog/sharing/server',
  );
  return {
    ...actual,
    resolveCachedShortShareLanding: (...args: unknown[]) => mockResolveCachedShortShareLanding(...args),
  };
});

const readyResult = {
  kind: 'ready',
  source: 'short',
  backgroundVersion: 'v51',
  modalClosePath: '/v51',
  title: '林若悠 的角色设定片段 - 《道渊》WIKI',
  description: '玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。',
  ogImagePath: '/api/og?share=frag123xyz',
  version: 'v49',
  shareId: 'frag123xyz',
  character: { name: '林若悠' },
  shareLanding: {
    name: '林若悠',
    version: 'v49',
    rev: 2,
    message: '这段很关键',
    fragment: '功法/能力：空明幻体',
  },
} as ReadyShareLanding;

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

  it('renders the short-share modal with the server-resolved image aspect', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected runtime image probe'));
    mockResolveCachedShortShareLanding.mockResolvedValueOnce(readyResult);

    try {
      renderShareModal(await ShareIdModalPage({
        params: Promise.resolve({ id: 'frag123xyz' }),
      }));
      await waitForPreferenceHydration();

      const dialog = await screen.findByRole('dialog', { name: '林若悠' });
      expect(dialog.style.getPropertyValue('--modal-image-aspect')).not.toBe('0.667');
      expect(dialog.style.getPropertyValue('--modal-image-height-ratio')).not.toBe('1.499');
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
      toastMessage: '分享链接已过期',
      title: '分享已过期 - 《道渊》WIKI',
      description: '这条分享链接已过期，点击进入《道渊》WIKI首页。',
      ogImagePath: '/api/og?expired=1',
    } satisfies ShareLandingResult);

    const { container } = renderShareModal(await ShareIdModalPage({
      params: Promise.resolve({ id: 'expired1' }),
    }));
    await waitForPreferenceHydration();

    expect(container).toBeEmptyDOMElement();
  });
});
