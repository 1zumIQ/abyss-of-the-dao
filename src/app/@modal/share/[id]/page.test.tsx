import { render, screen } from '@testing-library/react';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { UserPreferencesProvider } from '../../../../components/UserPreferencesProvider';
import ShareIdModalPage from './page';
import type { ShareLandingResult } from '../../../../server/share-landing';

const mockResolveCachedShortShareLanding = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  usePathname: jest.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

jest.mock('../../../../server/share-landing', () => {
  const actual = jest.requireActual('../../../../server/share-landing');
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
  title: '林若悠 的角色设定片段 - 《道渊》人物小全',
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
} as ShareLandingResult;

describe('/@modal/share/[id] page', () => {
  beforeEach(() => {
    mockResolveCachedShortShareLanding.mockReset();
    window.history.replaceState({}, '', '/share/frag123xyz');
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('renders the stored short-share modal without expanding the share payload into the URL', async () => {
    mockResolveCachedShortShareLanding.mockResolvedValueOnce(readyResult);

    render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          {await ShareIdModalPage({
            params: Promise.resolve({ id: 'frag123xyz' }),
          })}
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );

    expect(mockResolveCachedShortShareLanding).toHaveBeenCalledWith('frag123xyz');
    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
    expect(window.location.href).toContain('/share/frag123xyz');
    expect(window.location.href).not.toContain('fragment=');
    expect(window.location.href).not.toContain('message=');
  });

  it('renders the short-share modal with the server-resolved image aspect', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected runtime image probe'));
    mockResolveCachedShortShareLanding.mockResolvedValueOnce(readyResult);

    try {
      render(
        <NuqsAdapter>
          <UserPreferencesProvider initialVersion="v51">
            {await ShareIdModalPage({
              params: Promise.resolve({ id: 'frag123xyz' }),
            })}
          </UserPreferencesProvider>
        </NuqsAdapter>,
      );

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
      title: '分享已过期 - 《道渊》人物小全',
      description: '这条分享链接已过期，点击进入《道渊》人物小全首页。',
      ogImagePath: '/api/og?expired=1',
    } satisfies ShareLandingResult);

    const { container } = render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          {await ShareIdModalPage({
            params: Promise.resolve({ id: 'expired1' }),
          })}
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );

    expect(container).toBeEmptyDOMElement();
  });
});
