/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  consumerDirectoryPageCodec,
  consumerExactReleasePageCodec,
  consumerPackagePageCodec,
  consumerPublisherPageCodec,
  packageListQueryCodec,
  type ConsumerDirectoryPageV2,
} from '@/modules/registry/domain';

import { ConsumerDirectoryPage } from './ConsumerDirectoryPage';
import { ConsumerExactReleasePage } from './ConsumerExactReleasePage';
import { ConsumerNotFoundRecovery } from './ConsumerNotFoundRecovery';
import { ConsumerPackagePage } from './ConsumerPackagePage';
import { ConsumerPublisherPage } from './ConsumerPublisherPage';

const mockedPreview = vi.hoisted(() => ({
  query: vi.fn(),
  setPackageIntent: vi.fn(),
  value: {} as Record<string, unknown>,
}));
const mockedNavigation = vi.hoisted(() => ({
  pathname: '/workshop',
  searchParams: new URLSearchParams(),
  router: {
    replace: () => undefined,
    push: () => undefined,
  },
}));

vi.mock('@/modules/local-preview/ui/session', () => ({
  useWorkshopPreview: () => mockedPreview.value,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => mockedNavigation.pathname,
  useSearchParams: () => mockedNavigation.searchParams,
  useRouter: () => mockedNavigation.router,
}));

vi.mock('next/form', () => ({
  default: ({ children, ...props }: ComponentProps<'form'>) => (
    <form {...props}>{children}</form>
  ),
}));

vi.mock('next/link', () => ({
  default: ({ children, href, ...props }: Readonly<{
    children: ReactNode;
    href: string;
  }>) => <a {...props} href={href}>{children}</a>,
}));

vi.mock('@daoyuan/ui/badge', () => ({
  Badge: ({ children }: Readonly<{ children: ReactNode }>) => <span>{children}</span>,
}));

const query = packageListQueryCodec.decode(packageListQueryCodec.encode({
  query: null,
  type: 'all',
  cursor: null,
  limit: 30,
})).data;

function directoryPage(
  packageId: string,
  displayName: string,
  version: string,
): ConsumerDirectoryPageV2 {
  return {
    items: [{
      packageId,
      type: 'dlc',
      publisher: null,
      thumbnail: null,
      latestRelease: {
        version,
        displayName,
        summary: `${displayName} summary`,
        publishedAt: '2026-07-20T00:00:00.000Z',
      },
      recentAvailableVersions: [version],
    }],
    nextCursor: null,
  };
}

function previewState() {
  return {
    card: null,
    readOnly: false,
    packageIntents: [],
    projection: { graph: { nodes: [] } },
  };
}

const detailPackageId = 'dlc:daoyuan.recovery';
const releaseSummary = {
  version: '2.0.0',
  displayName: 'Recovered Release',
  summary: 'Recovered release summary',
  publishedAt: '2026-07-20T00:00:00.000Z',
} as const;
const exactRelease = {
  ...releaseSummary,
  packageId: detailPackageId,
  type: 'dlc' as const,
  publisher: null,
  availability: 'available' as const,
  contentCounts: {
    worldbook: 1,
    character: 0,
    regex: 0,
    styles: 0,
    assets: 0,
  },
  relationCounts: { dependencies: 1, conflicts: 0 },
  relations: {
    dependencies: [{ targetId: 'daoyuan.core', range: '>=5.2.0 <6.0.0' }],
    conflicts: [],
    totalCount: 1,
    truncated: false,
  },
  artifact: {
    sha256: 'a'.repeat(64),
    byteLength: 2_048,
    mediaType: 'application/vnd.daoyuan.dymod+zip' as const,
  },
};
const releaseHistory = {
  packageId: detailPackageId,
  type: 'dlc' as const,
  releases: [{ ...releaseSummary, availability: 'available' as const }],
};
const packageProjection = consumerPackagePageCodec.encode({
  detail: {
    packageId: detailPackageId,
    type: 'dlc',
    publisher: null,
    latestRelease: exactRelease,
  },
  history: releaseHistory,
});
const exactProjection = consumerExactReleasePageCodec.encode({
  package: {
    packageId: detailPackageId,
    type: 'dlc',
    publisher: null,
    latestRelease: { ...releaseSummary, availability: 'available' },
  },
  release: exactRelease,
  history: releaseHistory,
});
const yankedExactProjection = consumerExactReleasePageCodec.encode({
  package: {
    packageId: detailPackageId,
    type: 'dlc',
    publisher: null,
    latestRelease: null,
  },
  release: {
    ...exactRelease,
    availability: 'yanked',
  },
  history: {
    ...releaseHistory,
    releases: [{ ...releaseSummary, availability: 'yanked' }],
  },
});

describe('consumer directory Registry takeover', () => {
  beforeEach(() => {
    mockedNavigation.pathname = '/workshop';
    mockedNavigation.searchParams = new URLSearchParams();
    mockedPreview.query.mockReset();
    mockedPreview.setPackageIntent.mockReset();
    mockedPreview.setPackageIntent.mockResolvedValue(true);
    mockedPreview.value = {
      actions: { setPackageIntent: mockedPreview.setPackageIntent },
      consumerRegistry: { query: mockedPreview.query },
      state: previewState(),
    };
  });

  it('atomically replaces the complete SSR A page with Worker B', async () => {
    const serverPage = directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0');
    const workerPage = directoryPage('dlc:daoyuan.beta', 'Beta', '2.0.0');
    let resolveQuery!: (value: unknown) => void;
    mockedPreview.query.mockReturnValue(new Promise((resolve) => {
      resolveQuery = resolve;
    }));
    const view = render(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(serverPage)}
        query={query}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Alpha' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Beta' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('发布保障')).not.toBeInTheDocument();
    expect(screen.queryByText('Ed25519 签名')).not.toBeInTheDocument();
    expect(view.container.firstElementChild).toHaveAttribute(
      'data-registry-source',
      'server',
    );

    await act(async () => {
      resolveQuery({
        kind: 'directory',
        projection: consumerDirectoryPageCodec.encode(workerPage),
      });
    });

    expect(screen.getByRole('heading', { name: 'Beta' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Alpha' })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'v2.0.0' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'v1.0.0' })).not.toBeInTheDocument();
    expect(view.container.firstElementChild).toHaveAttribute(
      'data-registry-source',
      'worker',
    );
  });

  it('fails closed instead of exposing a new SSR generation after takeover', async () => {
    mockedPreview.query.mockResolvedValueOnce({
      kind: 'directory',
      projection: consumerDirectoryPageCodec.encode(
        directoryPage('dlc:daoyuan.worker', 'Worker Pinned', '2.0.0'),
      ),
    });
    const view = render(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.server', 'Server Initial', '1.0.0'),
        )}
        query={query}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Worker Pinned' }))
        .toBeInTheDocument();
    });

    let rejectNextRoute!: (reason: unknown) => void;
    mockedPreview.query.mockReturnValueOnce(new Promise((_, reject) => {
      rejectNextRoute = reject;
    }));
    view.rerender(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.server_next', 'Server Next', '3.0.0'),
        )}
        query={{ ...query, query: 'next' }}
      />,
    );

    expect(screen.getByText('正在查找这个内容。'))
      .toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Worker Pinned' }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Server Next' }))
      .not.toBeInTheDocument();

    await act(async () => rejectNextRoute(new Error('snapshot unavailable')));
    expect(screen.getByText('公开目录暂时无法加载')).toBeInTheDocument();
    expect(screen.getByText('请刷新页面后重试。')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Server Next' }))
      .not.toBeInTheDocument();
  });

  it('retains the complete SSR projection read-only when Worker takeover fails', async () => {
    const serverPage = directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0');
    mockedPreview.query.mockRejectedValue(new Error('worker unavailable'));
    render(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(serverPage)}
        query={query}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('暂时无法调整，请刷新后重试')).toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: 'Alpha' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '加入预览' })).toBeDisabled();
  });

  it('submits filters through Next Form without a document reload contract', () => {
    mockedPreview.query.mockReturnValue(new Promise(() => undefined));
    render(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0'),
        )}
        query={query}
      />,
    );

    expect(screen.getByRole('search')).toHaveAttribute('action', '/workshop');
    expect(screen.getByRole('search')).not.toHaveAttribute('method', 'post');
  });

  it('recovers an RSC 404 from the older Worker-pinned publisher Index', async () => {
    const publisherId = `pub_v1_${'a'.repeat(32)}`;
    mockedPreview.query.mockResolvedValue({
      kind: 'publisher',
      projection: consumerPublisherPageCodec.encode({
        publisher: {
          publisherId,
          currentDisplayName: 'Pinned Publisher',
          currentAvatarUrl: null,
        },
        packages: { items: [], nextCursor: null },
      }),
    });
    render(
      <ConsumerPublisherPage
        cursor={null}
        initialProjection={null}
        publisherId={publisherId}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Pinned Publisher' }))
        .toBeInTheDocument();
    });
    expect(screen.queryByText('没有找到这个公开内容')).not.toBeInTheDocument();
  });

  it('retains the real 404 fallback when pinned recovery fails', async () => {
    const publisherId = `pub_v1_${'b'.repeat(32)}`;
    mockedPreview.query.mockRejectedValue(new Error('recovery unavailable'));
    render(
      <ConsumerPublisherPage
        cursor={null}
        initialProjection={null}
        publisherId={publisherId}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('它可能尚未发布、已经撤回，或链接不完整。'))
        .toBeInTheDocument();
    });
    expect(screen.getByText('没有找到这个公开内容')).toBeInTheDocument();
  });

  it('keeps candidate actions disabled for an unsupported imported card', async () => {
    const serverPage = directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0');
    mockedPreview.value = {
      ...mockedPreview.value,
      state: {
        ...previewState(),
        card: { status: 'unsupported-card' },
      },
    };
    mockedPreview.query.mockResolvedValue({
      kind: 'directory',
      projection: consumerDirectoryPageCodec.encode(serverPage),
    });
    render(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(serverPage)}
        query={query}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('当前角色卡版本暂不支持调整扩展'))
        .toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: '加入预览' })).toBeDisabled();
  });

  it('keeps removal available for an unsupported card with an installed yanked release', async () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      state: {
        card: { status: 'unsupported-card' },
        readOnly: false,
        packageIntents: [],
        projection: {
          graph: {
            nodes: [{
              kind: 'package',
              ownerId: detailPackageId,
              membership: { actual: true, proposed: true },
              versions: { actual: '2.0.0', proposed: '2.0.0' },
              hardPinned: false,
            }],
          },
        },
      },
    };
    mockedPreview.query.mockResolvedValue({
      kind: 'exact-release',
      projection: yankedExactProjection,
    });
    render(
      <ConsumerExactReleasePage
        initialProjection={yankedExactProjection}
        packageId={detailPackageId}
        version="2.0.0"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('当前角色卡版本暂不支持调整扩展'))
        .toBeInTheDocument();
    });
    const remove = screen.getByRole('button', { name: '移出配置' });
    expect(remove).toBeEnabled();
    expect(screen.queryByRole('button', { name: /加入|切换|锁定/ }))
      .not.toBeInTheDocument();

    fireEvent.click(remove);
    await waitFor(() => {
      expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
        detailPackageId,
        { operation: 'remove' },
      );
    });
  });

  it('recovers package and exact-release 404s from the Worker-pinned Index', async () => {
    mockedPreview.query.mockResolvedValue({
      kind: 'latest-package',
      projection: packageProjection,
    });
    const packageView = render(
      <ConsumerPackagePage
        initialProjection={null}
        packageId={detailPackageId}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Recovered Release' }))
        .toBeInTheDocument();
    });
    packageView.unmount();

    mockedPreview.query.mockResolvedValue({
      kind: 'exact-release',
      projection: exactProjection,
    });
    render(
      <ConsumerExactReleasePage
        initialProjection={null}
        packageId={detailPackageId}
        version="2.0.0"
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Recovered Release' }))
        .toBeInTheDocument();
    });
  });

  it('atomically replaces stale SSR detail with pinned not-found', async () => {
    mockedPreview.query.mockResolvedValue({
      kind: 'not-found',
      resource: 'package',
    });
    render(
      <ConsumerPackagePage
        initialProjection={packageProjection}
        packageId={detailPackageId}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Recovered Release' }))
      .toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('没有找到这个公开内容')).toBeInTheDocument();
    });
    expect(screen.queryByRole('heading', { name: 'Recovered Release' }))
      .not.toBeInTheDocument();
  });

  it('drops a late Worker result after the directory route query changes', async () => {
    let resolveFirst!: (value: unknown) => void;
    let resolveSecond!: (value: unknown) => void;
    mockedPreview.query
      .mockReturnValueOnce(new Promise((resolve) => {
        resolveFirst = resolve;
      }))
      .mockReturnValueOnce(new Promise((resolve) => {
        resolveSecond = resolve;
      }));
    const view = render(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0'),
        )}
        query={query}
      />,
    );
    const filteredQuery = { ...query, query: 'Beta' };
    view.rerender(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.server_beta', 'Server Beta', '1.0.0'),
        )}
        query={filteredQuery}
      />,
    );
    await act(async () => {
      resolveSecond({
        kind: 'directory',
        projection: consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.worker_beta', 'Worker Beta', '2.0.0'),
        ),
      });
    });
    expect(screen.getByRole('heading', { name: 'Worker Beta' }))
      .toBeInTheDocument();

    await act(async () => {
      resolveFirst({
        kind: 'directory',
        projection: consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.late_alpha', 'Late Alpha', '3.0.0'),
        ),
      });
    });
    expect(screen.getByRole('heading', { name: 'Worker Beta' }))
      .toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Late Alpha' }))
      .not.toBeInTheDocument();
  });

  it.each([
    {
      pathname: '/workshop/publishers/pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      result: {
        kind: 'publisher' as const,
        projection: consumerPublisherPageCodec.encode({
          publisher: {
            publisherId: `pub_v1_${'a'.repeat(32)}`,
            currentDisplayName: 'Path Publisher',
            currentAvatarUrl: null,
          },
          packages: { items: [], nextCursor: null },
        }),
      },
      heading: 'Path Publisher',
    },
    {
      pathname: '/workshop/packages/dlc%3Adaoyuan.recovery',
      result: { kind: 'latest-package' as const, projection: packageProjection },
      heading: 'Recovered Release',
    },
    {
      pathname: '/workshop/packages/dlc%3Adaoyuan.recovery/releases/2.0.0',
      result: { kind: 'exact-release' as const, projection: exactProjection },
      heading: 'Recovered Release',
    },
  ])('routes pinned recovery for $pathname', async ({ pathname, result, heading }) => {
    mockedNavigation.pathname = pathname;
    mockedPreview.query.mockResolvedValue(result);
    render(<ConsumerNotFoundRecovery />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    });
  });
});
