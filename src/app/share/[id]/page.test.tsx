import { render, screen } from '@testing-library/react';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { UserPreferencesProvider } from '../../../components/UserPreferencesProvider';
import ShareIdPage, { dynamic, generateMetadata, revalidate } from './page';
import type { ReadyShareLanding, ShareLandingResult } from '../../../server/share-landing';

const mockResolveCachedShortShareLanding = jest.fn();
const notFoundMock = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

jest.mock('next/navigation', () => ({
  notFound: () => notFoundMock(),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  usePathname: jest.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

jest.mock('../../../server/share-landing', () => {
  const actual = jest.requireActual('../../../server/share-landing');
  return {
    ...actual,
    resolveCachedShortShareLanding: (...args: unknown[]) => mockResolveCachedShortShareLanding(...args),
  };
});

function renderSharePage(node: React.ReactNode) {
  return render(
    <NuqsAdapter>
      <UserPreferencesProvider initialVersion="v51">
        {node}
      </UserPreferencesProvider>
    </NuqsAdapter>,
  );
}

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
} as ReadyShareLanding;

describe('/share/[id] page', () => {
  beforeEach(() => {
    mockResolveCachedShortShareLanding.mockReset();
    notFoundMock.mockClear();
    window.history.replaceState({}, '', '/share/frag123xyz');
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('opts the short share landing page into request-time rendering', () => {
    expect(dynamic).toBe('force-dynamic');
    expect(revalidate).toBe(0);
  });

  it('generates short-share metadata without exposing stored message or fragment text', async () => {
    mockResolveCachedShortShareLanding.mockResolvedValueOnce(readyResult);

    const metadata = await generateMetadata({
      params: Promise.resolve({ id: 'frag123xyz' }),
    });

    expect(metadata).toMatchObject({
      title: readyResult.title,
      openGraph: {
        title: readyResult.title,
        images: [
          {
            url: '/api/og?share=frag123xyz',
            width: 1200,
            height: 630,
            alt: readyResult.title,
          },
        ],
      },
      twitter: {
        card: 'summary_large_image',
        title: readyResult.title,
        images: ['/api/og?share=frag123xyz'],
      },
    });
    expect(JSON.stringify(metadata)).not.toContain('这段很关键');
    expect(JSON.stringify(metadata)).not.toContain('功法/能力');
  });

  it('renders the default gallery with an expired-share toast when the short link is gone', async () => {
    mockResolveCachedShortShareLanding.mockResolvedValueOnce({
      kind: 'expired',
      backgroundVersion: 'v51',
      modalClosePath: '/v51',
      toastMessage: '分享链接已过期',
      title: '分享已过期 - 《道渊》人物小全',
      description: '这条分享链接已过期，点击进入《道渊》人物小全首页。',
      ogImagePath: '/api/og?expired=1',
    } satisfies ShareLandingResult);

    renderSharePage(await ShareIdPage({
      params: Promise.resolve({ id: 'expired1' }),
    }));

    expect(await screen.findByText('《道渊》人物小全')).toBeInTheDocument();
    expect(await screen.findByRole('status')).toHaveTextContent('分享链接已过期');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('uses notFound for invalid short share ids', async () => {
    mockResolveCachedShortShareLanding.mockResolvedValueOnce({
      kind: 'invalid',
      reason: 'share-id-required',
    } satisfies ShareLandingResult);

    await expect(ShareIdPage({
      params: Promise.resolve({ id: 'bad!' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalled();
  });
});
