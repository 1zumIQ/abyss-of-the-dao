import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { UserPreferencesProvider } from '../../../components/UserPreferencesProvider';
import ShareModalPage from './page';
import type { ShareLandingResult } from '../../../server/share-landing';

const replaceMock = jest.fn();
const backMock = jest.fn();
const pushMock = jest.fn();
const mockResolveCachedDirectShareLanding = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock, back: backMock }),
  usePathname: jest.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

jest.mock('../../../server/share-landing', () => {
  const actual = jest.requireActual('../../../server/share-landing');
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
  title: '林若悠 的角色设定片段 - 《道渊》人物小全',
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
} as ShareLandingResult;

describe('/@modal/share page', () => {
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

    render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          {await ShareModalPage({
            searchParams: Promise.resolve({ name: '林若悠', version: 'v49', rev: '2' }),
          })}
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );

    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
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
      title: '分享已过期 - 《道渊》人物小全',
      description: '这条分享链接已过期，点击进入《道渊》人物小全首页。',
      ogImagePath: '/api/og?expired=1',
    } satisfies ShareLandingResult);

    const { container } = render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          {await ShareModalPage({
            searchParams: Promise.resolve({ name: '林若悠', version: 'v49' }),
          })}
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('renders the direct-share modal with the dataset image aspect without runtime probing', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected runtime image probe'));
    mockResolveCachedDirectShareLanding.mockResolvedValueOnce(readyResult);

    try {
      render(
        <NuqsAdapter>
          <UserPreferencesProvider initialVersion="v51">
            {await ShareModalPage({
              searchParams: Promise.resolve({ name: '林若悠', version: 'v49', rev: '2' }),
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
});
