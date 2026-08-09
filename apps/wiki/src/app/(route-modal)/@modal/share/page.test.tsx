import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provider } from '@/tooling/testing/render-with-providers';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ModalInteractionProvider } from '@/modules/catalog/modal/client';
import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import { ToastProvider } from '@/shared/ui';
import { renderWithProviders } from '@/tooling/testing/render-with-providers';
import ShareModalPage from './page';
import type { ReadyShareLanding, ShareLandingResult } from '@/modules/catalog/sharing/server';
import {
  encodeFavoriteListPreference,
  encodeVersionPreference,
  FAVORITES_STORAGE_KEY,
  VERSION_STORAGE_KEY,
} from '@/modules/catalog/preferences/domain';

const replaceMock = vi.hoisted(() => vi.fn());
const backMock = vi.hoisted(() => vi.fn());
const pushMock = vi.hoisted(() => vi.fn());
const mockResolveCachedDirectShareLanding = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  useRouter: () => ({ push: pushMock, replace: replaceMock, back: backMock }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });

vi.mock('@/modules/catalog/sharing/server', async () => {
  const actual = await vi.importActual<typeof import('@/modules/catalog/sharing/server')>(
    '@/modules/catalog/sharing/server',
  );
  return {
    ...actual,
    resolveCachedDirectShareLanding: (...args: unknown[]) => mockResolveCachedDirectShareLanding(...args),
  };
});

const readyResult = {
  kind: 'ready',
  source: 'direct',
  backgroundVersion: 'v51',
  modalClosePath: '/v51',
  title: '林若悠 的角色设定片段 - 《道渊》WIKI',
  description: '玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。',
  ogImagePath: '/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2',
  version: 'v49',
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

describe('/(route-modal)/@modal/share page', () => {
  beforeEach(() => {
    replaceMock.mockClear();
    backMock.mockClear();
    pushMock.mockClear();
    mockResolveCachedDirectShareLanding.mockReset();
    window.history.replaceState({}, '', '/share?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49');
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('renders the direct share modal and closes back to the clean gallery path', async () => {
    const user = userEvent.setup();
    mockResolveCachedDirectShareLanding.mockResolvedValueOnce(readyResult);

    renderShareModal(await ShareModalPage({
      searchParams: Promise.resolve({ name: '林若悠', version: 'v49', rev: '2' }),
    }));
    await waitForPreferenceHydration();

    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
    expect(pushMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: '关闭详情' }));

    expect(replaceMock).toHaveBeenCalledWith('/v51');
    expect(backMock).not.toHaveBeenCalled();
  });

  it('renders nothing for terminal non-ready share states', async () => {
    mockResolveCachedDirectShareLanding.mockResolvedValueOnce({
      kind: 'expired',
      backgroundVersion: 'v51',
      modalClosePath: '/v51',
      toastMessage: '分享链接已过期',
      title: '分享已过期 - 《道渊》WIKI',
      description: '这条分享链接已过期，点击进入《道渊》WIKI首页。',
      ogImagePath: '/api/og?expired=1',
    } satisfies ShareLandingResult);

    const { container } = renderShareModal(await ShareModalPage({
      searchParams: Promise.resolve({ name: '林若悠', version: 'v49' }),
    }));
    await waitForPreferenceHydration();

    expect(container).toBeEmptyDOMElement();
  });

  it('renders the direct-share modal with the dataset image aspect without runtime probing', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected runtime image probe'));
    mockResolveCachedDirectShareLanding.mockResolvedValueOnce(readyResult);

    try {
      renderShareModal(await ShareModalPage({
        searchParams: Promise.resolve({ name: '林若悠', version: 'v49', rev: '2' }),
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
});
