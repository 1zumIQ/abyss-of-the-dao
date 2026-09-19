import { DYMOD_ARTIFACT_MEDIA_TYPE } from '@daoyuan/catalog/embed/protocol/workshop-dymod/media-types';

/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WorkshopNoticeRegion } from '@/modules/shell/ui/WorkshopNotice';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

import {
  consumerDirectoryPageCodec,
  consumerExactReleasePageCodec,
  consumerPackagePageCodec,
  consumerPublisherPageCodec,
  type ConsumerDirectoryPageV1,
} from '@/modules/registry/domain';
import type {
  ConsumerReleaseContentV1,
} from '@/modules/registry/domain/release-document-presentation';
import {
  WorkshopPreviewConsumerDirectoryPage as ConsumerDirectoryPage,
  WorkshopPreviewConsumerExactReleasePage as ConsumerExactReleasePage,
  WorkshopPreviewConsumerNotFoundRecovery as ConsumerNotFoundRecovery,
  WorkshopPreviewConsumerPackagePage as ConsumerPackagePage,
  WorkshopPreviewConsumerPublisherPage as ConsumerPublisherPage,
} from '@/modules/local-preview/ui/session/WorkshopPreviewRegistryPages';
import type {
  WorkshopPreviewPackageSelection,
} from '@/modules/local-preview/ui/session';

const mockedPreview = vi.hoisted(() => ({
  packages: [] as { packageId: string; actual: boolean; proposed: boolean }[],
  query: vi.fn(),
  setPackageIntent: vi.fn(),
  value: {} as Record<string, unknown>,
}));
const mockedRegistry = vi.hoisted(() => ({
  query: vi.fn(),
  releaseContent: {
    open: vi.fn(),
    query: vi.fn(),
  },
  retry: vi.fn(),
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
const mockedDownloadCounts = vi.hoisted(() => ({
  packageCount: 12_345 as number | null,
  counts: new Map<string, number>(),
}));

vi.mock('@/modules/local-preview/ui/session/WorkshopPreviewProvider', () => ({
  useWorkshopPreview: () => ({ state: { projection: { packages: mockedPreview.packages } } }),
  useWorkshopPreviewPackage: (packageId: string) => ({
    command: {
      execute: (intent: unknown) => (
        (mockedPreview.value as {
          actions: { setPackageIntent(id: string, value: unknown): unknown };
        }).actions.setPackageIntent(packageId, intent)
      ),
      retry: () => Promise.resolve(false),
      state: {
        lastIntent: null,
        status: 'idle',
        successToken: 0,
      },
    },
    selection: (mockedPreview.value as {
      selection: WorkshopPreviewPackageSelection;
    }).selection,
  }),
}));

vi.mock(
  '@/modules/registry/ui/client/session/WorkshopConsumerRegistryContext',
  () => ({
    useWorkshopConsumerRegistry: () => mockedRegistry.value,
  }),
);

vi.mock('@/modules/registry/ui/client/use-package-download-counts', () => ({
  usePackageDownloadCount: () => mockedDownloadCounts.packageCount,
  usePackageDownloadCounts: () => ({ counts: mockedDownloadCounts.counts, failed: false, retry: vi.fn() }),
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
  default: ({ children, href, prefetch: _prefetch, ...props }: Readonly<{
    children: ReactNode;
    href: string;
    prefetch?: boolean;
  }>) => <a {...props} href={href}>{children}</a>,
}));

vi.mock('@daoyuan/ui/badge', () => ({
  Badge: ({ children }: Readonly<{ children: ReactNode }>) => <span>{children}</span>,
}));

function directoryPage(
  packageId: string,
  displayName: string,
  version: string,
): ConsumerDirectoryPageV1 {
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
        tags: ['story'],
        publishedAt: '2026-07-20T00:00:00.000Z',
      },
      recentAvailableVersions: [version],
    }],
    nextCursor: null,
  };
}

function previewSelection(
  overrides: Partial<WorkshopPreviewPackageSelection> = {},
): WorkshopPreviewPackageSelection {
  return Object.freeze({
    actualVersion: null,
    proposedVersion: null,
    actual: false,
    proposed: false,
    hardPinned: false,
    intent: null,
    unsupportedCard: false,
    ...overrides,
  });
}

function renderPage(element: ReactNode) {
  return render(<NuqsTestingAdapter>{element}</NuqsTestingAdapter>, { wrapper: WorkshopNoticeRegion });
}

const detailPackageId = 'dlc:daoyuan.recovery';
const releaseSummary = {
  version: '2.0.0',
  displayName: 'Recovered Release',
  summary: 'Recovered release summary',
  tags: ['story', 'visual'] as ['story', 'visual'],
  publishedAt: '2026-07-20T00:00:00.000Z',
} as const;
const exactRelease = {
  ...releaseSummary,
  packageId: detailPackageId,
  type: 'dlc' as const,
  publisher: null,
  availability: 'available' as const,
  contentCounts: {
    openingPresets: 0,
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
    mediaType: DYMOD_ARTIFACT_MEDIA_TYPE,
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

// 详情页的版本内容展示在挂载后自动读取 overview;空内容(无 README、
// 清单全为 0)不会渲染任何展示章节,避免干扰页面级断言。
const emptyReleaseContent: ConsumerReleaseContentV1 = {
  packageId: detailPackageId,
  version: '2.0.0',
  availability: 'available',
  readme: {
    preview: null,
    totalByteLength: 0,
    truncated: false,
    allowedImageUrls: [],
  },
  entries: { items: [], totalCount: 0, truncated: false },
  assets: { items: [], totalCount: 0, truncated: false },
  styles: { items: [], totalCount: 0, truncated: false },
  relations: { dependencies: [], conflicts: [], totalCount: 0, truncated: false },
};

describe('consumer directory Registry takeover', () => {
  afterEach(() => flushPendingUpdates());
  beforeEach(() => {
    mockedNavigation.pathname = '/workshop';
    mockedRegistry.query.mockReset();
    mockedPreview.setPackageIntent.mockReset();
    mockedPreview.setPackageIntent.mockResolvedValue(true);
    mockedRegistry.retry.mockReset();
    mockedRegistry.retry.mockResolvedValue(true);
    mockedRegistry.releaseContent.open.mockReset();
    mockedRegistry.releaseContent.open.mockResolvedValue(emptyReleaseContent);
    mockedRegistry.releaseContent.query.mockReset();
    mockedRegistry.value = {
      consumerRegistry: { query: mockedRegistry.query },
      failureReason: null,
      readOnly: false,
      releaseContent: mockedRegistry.releaseContent,
      retry: mockedRegistry.retry,
      status: 'ready',
    };
    mockedPreview.value = {
      actions: { setPackageIntent: mockedPreview.setPackageIntent },
      selection: previewSelection(),
    };
    mockedPreview.packages = [];
    mockedDownloadCounts.packageCount = 12_345;
    mockedDownloadCounts.counts = new Map();
  });

  it('filters actual installations while excluding pending installs and keeping favorites unavailable', async () => {
    const installed = directoryPage('dlc:daoyuan.installed', 'Installed item', '1.0.0');
    const pending = directoryPage('dlc:daoyuan.pending', 'Pending item', '1.0.0');
    mockedPreview.packages = [
      { packageId: installed.items[0]!.packageId, actual: true, proposed: false },
      { packageId: pending.items[0]!.packageId, actual: false, proposed: true },
    ];
    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));
    renderPage(<ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode({
      items: [...installed.items, ...pending.items], nextCursor: null,
    })} />);

    const scope = screen.getByRole('radiogroup', { name: '目录范围' });
    expect(within(scope).getByRole('radio', { name: '已收藏' })).toBeDisabled();
    fireEvent.click(within(scope).getByRole('radio', { name: '已安装' }));
    expect(screen.getByRole('heading', { name: 'Installed item' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Pending item' })).not.toBeInTheDocument();
    fireEvent.click(within(scope).getByRole('radio', { name: '全部类型' }));
    expect(screen.getByRole('heading', { name: 'Pending item' })).toBeInTheDocument();
    await flushPendingUpdates();
  });

  it('shows the same compact download metric across directory and detail routes', async () => {
    const directory = directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0');
    mockedDownloadCounts.counts = new Map([
      ['dlc:daoyuan.alpha', 12_345],
    ]);
    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));
    const directoryView = renderPage(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(directory)}
      />,
    );

    expect(screen.getByLabelText('下载量 12,345')).toHaveTextContent('1.2万');
    expect(screen.getByRole('list', { name: '主题标签' })).toHaveTextContent('剧情');
    directoryView.unmount();

    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));
    mockedRegistry.releaseContent.open.mockReturnValue(new Promise(() => undefined));
    const packageView = renderPage(
      <ConsumerPackagePage
        initialProjection={packageProjection}
        packageId={detailPackageId}
      />,
    );
    expect(screen.getByLabelText('下载量 12,345')).toHaveTextContent('1.2万');
    packageView.unmount();

    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));
    mockedRegistry.releaseContent.open.mockReturnValue(new Promise(() => undefined));
    renderPage(
      <ConsumerExactReleasePage
        initialProjection={exactProjection}
        packageId={detailPackageId}
        version="2.0.0"
      />,
    );
    expect(screen.getByLabelText('下载量 12,345')).toHaveTextContent('1.2万');
  });

  it.each([
    ['?query=Alpha', true],
    // 分页游标已不再是目录 URL 状态:遗留的 cursor 参数不再影响复用判断。
    ['?cursor=legacy_cursor', true],
    ['?query=Alpha&type=dlc', false],
    ['?query=Alpha&tag=story', false],
  ] as const)('reuses the directory SSR first page only for the default type/tag scope: %s', async (searchParams, reusable) => {
    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));
    render(<NuqsTestingAdapter searchParams={searchParams}>
      <ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(
        directoryPage('dlc:daoyuan.alpha', 'Alpha SSR', '1.0.0'),
      )} />
    </NuqsTestingAdapter>);
    expect(screen.queryByRole('heading', { name: 'Alpha SSR' }) !== null).toBe(reusable);
    await flushPendingUpdates();
  });

  it('reuses the publisher SSR first page', async () => {
    const publisherId = `pub_v1_${'e'.repeat(32)}`;
    const publisher = { publisherId, currentDisplayName: 'SSR Author', currentAvatarUrl: null };
    const packages = directoryPage(`mod:${publisherId}.alpha`, 'Alpha Published', '1.0.0');
    packages.items[0] = { ...packages.items[0], type: 'mod', publisher };
    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));
    render(<NuqsTestingAdapter searchParams="?query=Alpha&type=mod&tag=story">
      <ConsumerPublisherPage publisherId={publisherId}
        initialProjection={consumerPublisherPageCodec.encode({ publisher, packages })} />
    </NuqsTestingAdapter>);
    expect(screen.getByRole('heading', { name: 'Alpha Published' })).toBeInTheDocument();
    await flushPendingUpdates();
  });

  it('shows the same download metric on publisher directory cards', async () => {
    const publisherId = `pub_v1_${'c'.repeat(32)}`;
    const packageId = `mod:${publisherId}.alpha`;
    const publisher = {
      publisherId,
      currentDisplayName: 'Publisher Alpha',
      currentAvatarUrl: null,
    } as const;
    const packages = directoryPage(packageId, 'Publisher Package', '1.0.0');
    mockedDownloadCounts.counts = new Map([[packageId, 12_345]]);
    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));

    renderPage(
      <ConsumerPublisherPage
        initialProjection={consumerPublisherPageCodec.encode({
          publisher,
          packages: {
            ...packages,
            items: packages.items.map((item) => ({
              ...item,
              type: 'mod' as const,
              publisher,
            })),
          },
        })}
        publisherId={publisherId}
      />,
    );
    await flushPendingUpdates();

    expect(screen.getByLabelText('下载量 12,345')).toHaveTextContent('1.2万');
  });

  it('filters and sorts the full publisher collection without leaving the author scope', async () => {
    const publisherId = `pub_v1_${'d'.repeat(32)}`;
    const publisher = { publisherId, currentDisplayName: 'Scoped Author', currentAvatarUrl: null };
    const alpha = directoryPage(`mod:${publisherId}.alpha`, 'Alpha Story', '1.0.0');
    const beta = directoryPage(`mod:${publisherId}.beta`, 'Beta Character', '1.0.0');
    alpha.items[0] = { ...alpha.items[0], type: 'mod', publisher };
    beta.items[0] = { ...beta.items[0], type: 'mod', publisher,
      latestRelease: { ...beta.items[0].latestRelease, tags: ['character'] } };
    const first = { ...alpha, nextCursor: 'publisher_next' };
    mockedRegistry.query.mockImplementation((input: { kind: string; publisherId?: string; query: { data: { cursor: string | null } } }) => {
      if (input.kind !== 'publisher' || input.publisherId !== publisherId) return Promise.reject(new Error('Wrong scope'));
      return Promise.resolve({ kind: 'publisher', projection: consumerPublisherPageCodec.encode({
        publisher, packages: input.query.data.cursor === 'publisher_next' ? beta : first,
      }) });
    });
    mockedDownloadCounts.counts = new Map([[alpha.items[0].packageId, 1], [beta.items[0].packageId, 10]]);
    render(<NuqsTestingAdapter hasMemory resetUrlUpdateQueueOnMount={false}><ConsumerPublisherPage publisherId={publisherId}
      initialProjection={consumerPublisherPageCodec.encode({ publisher, packages: first })} /></NuqsTestingAdapter>);
    await screen.findByRole('heading', { name: 'Beta Character' });
    expect(screen.getByRole('heading', { name: 'Scoped Author' })).toBeInTheDocument();
    // 作者页与公开目录共用同一默认排序:随机,不承诺 Registry 先后。
    expect(screen.getByRole('radio', { name: '随机排序' })).toBeChecked();
    fireEvent.click(screen.getByRole('radio', { name: '按下载量排序' }));
    await waitFor(() => expect(within(screen.getByRole('region', { name: '公开内容' })).getAllByRole('heading')
      .map((heading) => heading.textContent)).toEqual(['Beta Character', 'Alpha Story']));
    const filters = within(screen.getByRole('complementary', { name: '目录筛选' }));
    fireEvent.click(filters.getByRole('radio', { name: '角色' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Alpha Story' })).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Beta Character' })).toBeInTheDocument();
    fireEvent.click(filters.getByRole('radio', { name: '官方 DLC' }));
    await screen.findByText('没有找到匹配的内容');
    fireEvent.click(filters.getByRole('radio', { name: '全部类型' }));
    await screen.findByRole('heading', { name: 'Beta Character' });
  });

  it('atomically replaces the complete SSR A page with Registry B', async () => {
    const serverPage = directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0');
    const registryPage = directoryPage('dlc:daoyuan.beta', 'Beta', '2.0.0');
    let resolveQuery!: (value: unknown) => void;
    mockedRegistry.query.mockReturnValue(new Promise((resolve) => {
      resolveQuery = resolve;
    }));
    renderPage(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(serverPage)}
      />,
    );

    expect(screen.getByRole('heading', { name: /^Alpha/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Beta/ })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('发布保障')).not.toBeInTheDocument();
    expect(screen.queryByText('Ed25519 签名')).not.toBeInTheDocument();

    await act(async () => {
      resolveQuery({
        kind: 'directory',
        projection: consumerDirectoryPageCodec.encode(registryPage),
      });
    });

    expect(screen.getByRole('heading', { name: /^Beta/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Alpha/ })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'v2.0.0' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'v1.0.0' })).not.toBeInTheDocument();
  });

  it('fails closed instead of exposing a new SSR generation after takeover', async () => {
    let rejectNextRoute!: (reason: unknown) => void;
    mockedRegistry.query.mockImplementation((
      registryQuery: { query: { data?: { type?: string } } },
    ) => (
      registryQuery.query.data?.type === 'dlc'
        ? new Promise<never>((_, reject) => {
          rejectNextRoute = reject;
        })
        : Promise.resolve({
          kind: 'directory',
          projection: consumerDirectoryPageCodec.encode(
            directoryPage('dlc:daoyuan.registry', 'Registry Pinned', '2.0.0'),
          ),
        })
    ));
    const view = renderPage(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.server', 'Server Initial', '1.0.0'),
        )}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /^Registry Pinned/ }))
        .toBeInTheDocument();
    });

    view.rerender(
      <NuqsTestingAdapter searchParams="type=dlc" hasMemory>
        <ConsumerDirectoryPage
          initialProjection={consumerDirectoryPageCodec.encode(
            directoryPage('dlc:daoyuan.server_next', 'Server Next', '3.0.0'),
          )}
        />
      </NuqsTestingAdapter>,
    );

    expect(screen.getByText('正在查找这个内容。'))
      .toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Registry Pinned/ }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Server Next/ }))
      .not.toBeInTheDocument();

    await waitFor(() => {
      expect(mockedRegistry.query).toHaveBeenCalledWith(
        expect.objectContaining({
          query: expect.objectContaining({ data: expect.objectContaining({ type: 'dlc' }) }),
        }),
      );
    });
    await act(async () => rejectNextRoute(new Error('snapshot unavailable')));
    expect(screen.getByText('公开目录暂时无法加载')).toBeInTheDocument();
    expect(screen.getByText(
      '暂时无法确认公开目录状态。请稍后重试，无需刷新页面。',
    ))
      .toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /^Server Next/ }))
      .not.toBeInTheDocument();

    mockedRegistry.query.mockResolvedValueOnce({
      kind: 'directory',
      projection: consumerDirectoryPageCodec.encode(
        directoryPage('dlc:daoyuan.recovered', 'Retry Recovered', '4.0.0'),
      ),
    });
    fireEvent.click(screen.getByRole('button', {
      name: '重新加载公开目录',
    }));

    expect(mockedRegistry.retry).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /^Retry Recovered/ }))
        .toBeInTheDocument();
    });
  });

  it('retains the complete SSR projection read-only when Registry takeover fails', async () => {
    const alpha = directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0');
    const beta = directoryPage('dlc:daoyuan.beta', 'Beta', '2.0.0');
    const serverPage = {
      items: [...alpha.items, ...beta.items],
      nextCursor: null,
    };
    mockedRegistry.query.mockRejectedValue(new Error('registry unavailable'));
    renderPage(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(serverPage)}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '重试公开目录' }))
        .toBeEnabled();
    });
    expect(screen.getByRole('heading', { name: /^Alpha/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^Beta/ })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: '安装' }))
      .toHaveLength(2);
    expect(screen.getAllByRole('button', { name: '安装' })[0])
      .toBeDisabled();
    expect(screen.getAllByRole('button', { name: '重试公开目录' }))
      .toHaveLength(1);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '重试公开目录' }));
      await Promise.resolve();
    });
    expect(mockedRegistry.retry).toHaveBeenCalledTimes(1);
  });

  it('keeps directory filters available while registry data is loading', async () => {
    mockedRegistry.query.mockReturnValue(new Promise(() => undefined));
    renderPage(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0'),
        )}
      />,
    );
    // The window virtualizer enables itself through queueMicrotask; settle
    // that deferred update inside act before asserting.
    await flushPendingUpdates();

    expect(screen.getByRole('complementary', { name: '目录筛选' })).toBeInTheDocument();
    expect(within(screen.getByRole('complementary', { name: '目录筛选' })).getByRole('radio', { name: '全部类型' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '全部主题' })).toBeChecked();
  });

  it('holds the partial collection behind the reveal until the walk completes, then sorts the full collection', async () => {
    const first = { ...directoryPage('dlc:daoyuan.first', 'First Page', '1.0.0'), nextCursor: 'page_two' };
    const second = directoryPage('dlc:daoyuan.second', 'Second Page', '1.0.0');
    mockedDownloadCounts.counts = new Map([['dlc:daoyuan.first', 1], ['dlc:daoyuan.second', 9]]);
    let resolveNext!: (value: unknown) => void;
    mockedRegistry.query.mockImplementation((input: { query: { data: { cursor: string | null } } }) => (
      input.query.data.cursor === 'page_two'
        ? new Promise((resolve) => { resolveNext = resolve; })
        : Promise.resolve({ kind: 'directory', projection: consumerDirectoryPageCodec.encode(first) })
    ));
    render(
      <NuqsTestingAdapter searchParams="?tag=story" hasMemory resetUrlUpdateQueueOnMount={false}>
        <ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(first)} />
      </NuqsTestingAdapter>,
    );
    // 续读完成前第一页不绘制:随机总序在完整集合上才是最终排列,提前画出会被续读
    // 插入的条目重排(见 workshop-directory-random-final-order)。
    await screen.findByRole('heading', { name: /^First Page/, hidden: true });
    await waitFor(() => expect(resolveNext).toBeTypeOf('function'));
    expect(screen.getByText('正在整理目录内容')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^First Page/, hidden: true })).not.toBeVisible();
    // 筛选与排序控件在等待期间保持可交互。
    expect(screen.getByRole('complementary', { name: '目录筛选' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '剧情' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '随机排序' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '按下载量排序' })).toBeDisabled();
    await act(async () => resolveNext({ kind: 'directory', projection: consumerDirectoryPageCodec.encode(second) }));
    await screen.findByRole('heading', { name: /^Second Page/ });
    expect(screen.getByRole('heading', { name: /^First Page/ })).toBeVisible();
    const titles = () => within(screen.getByRole('region', { name: '公开内容' })).getAllByRole('heading').map((heading) => heading.textContent);
    // 默认随机顺序对页面内的每项都保持同一总序,但不承诺 Registry 的先后。
    expect(titles().slice().sort()).toEqual(['First Page', 'Second Page']);
    fireEvent.click(screen.getByRole('radio', { name: '按下载量排序' }));
    await waitFor(() => expect(titles()).toEqual(['Second Page', 'First Page']));
    fireEvent.click(screen.getByRole('radio', { name: '按发布时间排序' }));
    await waitFor(() => expect(titles()).toEqual(['First Page', 'Second Page']));
    expect(screen.getByRole('radio', { name: '剧情' })).toBeChecked();
  });

  it('writes the sort selection to the URL and never a page cursor', async () => {
    const onUrlUpdate = vi.fn();
    const first = directoryPage('dlc:daoyuan.first', 'First Page', '1.0.0');
    mockedRegistry.query.mockResolvedValue({
      kind: 'directory',
      projection: consumerDirectoryPageCodec.encode(first),
    });
    render(
      <NuqsTestingAdapter hasMemory resetUrlUpdateQueueOnMount={false} onUrlUpdate={onUrlUpdate}>
        <ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(first)} />
      </NuqsTestingAdapter>,
      { wrapper: WorkshopNoticeRegion },
    );
    await screen.findByRole('heading', { name: 'First Page' });
    const lastSearchParams = () => onUrlUpdate.mock.calls.at(-1)?.[0].searchParams as URLSearchParams;

    fireEvent.click(screen.getByRole('radio', { name: '按发布时间排序' }));
    await waitFor(() => expect(lastSearchParams().get('sort')).toBe('latest'));

    fireEvent.click(screen.getByRole('radio', { name: '按下载量排序' }));
    await waitFor(() => expect(lastSearchParams().get('sort')).toBe('downloads'));
    // 目录是一份走完游标链的虚拟列表,没有页位置可回写。
    expect(lastSearchParams().has('cursor')).toBe(false);
  });

  it('retains readable cards after a continuation fails and retries without duplicates', async () => {
    const first = { ...directoryPage('dlc:daoyuan.first', 'First Page', '1.0.0'), nextCursor: 'page_two' };
    const second = directoryPage('dlc:daoyuan.second', 'Second Page', '1.0.0');
    let unavailable = true;
    mockedRegistry.query.mockImplementation((input: { query: { data: { cursor: string | null } } }) => {
      if (input.query.data.cursor !== 'page_two') return Promise.resolve({ kind: 'directory', projection: consumerDirectoryPageCodec.encode(first) });
      return unavailable ? Promise.reject(new Error('Temporarily unavailable'))
        : Promise.resolve({ kind: 'directory', projection: consumerDirectoryPageCodec.encode(second) });
    });
    render(<NuqsTestingAdapter><ConsumerDirectoryPage initialProjection={consumerDirectoryPageCodec.encode(first)} /></NuqsTestingAdapter>);
    await screen.findByRole('button', { name: '重试加载' });
    expect(screen.getByRole('heading', { name: 'First Page' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '按下载量排序' })).toBeDisabled();
    unavailable = false;
    fireEvent.click(screen.getByRole('button', { name: '重试加载' }));
    await screen.findByRole('heading', { name: 'Second Page' });
    expect(screen.getAllByRole('heading', { name: 'First Page' })).toHaveLength(1);
  });

  it('recovers an RSC 404 from the older Registry-pinned publisher Index', async () => {
    const publisherId = `pub_v1_${'a'.repeat(32)}`;
    mockedRegistry.query.mockResolvedValue({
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
    renderPage(
      <ConsumerPublisherPage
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
    mockedRegistry.query.mockRejectedValue(new Error('recovery unavailable'));
    renderPage(
      <ConsumerPublisherPage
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
      selection: previewSelection({ unsupportedCard: true }),
    };
    mockedRegistry.query.mockResolvedValue({
      kind: 'directory',
      projection: consumerDirectoryPageCodec.encode(serverPage),
    });
    renderPage(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(serverPage)}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('status', { name: /当前角色卡版本暂不支持安装扩展/ }))
        .toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: '安装' })).toBeDisabled();
  });

  it('keeps removal available for an unsupported card with an installed yanked release', async () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: previewSelection({
        actualVersion: '2.0.0',
        proposedVersion: '2.0.0',
        actual: true,
        proposed: true,
        unsupportedCard: true,
      }),
    };
    mockedRegistry.query.mockResolvedValue({
      kind: 'exact-release',
      projection: yankedExactProjection,
    });
    renderPage(
      <ConsumerExactReleasePage
        initialProjection={yankedExactProjection}
        packageId={detailPackageId}
        version="2.0.0"
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/当前角色卡版本暂不支持安装扩展/))
        .toBeInTheDocument();
    });
    const remove = screen.getByRole('button', { name: '卸载' });
    expect(remove).toBeEnabled();
    expect(screen.queryByRole('button', { name: /安装|切换|固定/ }))
      .not.toBeInTheDocument();

    fireEvent.click(remove);
    await waitFor(() => {
      expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
        detailPackageId,
        { operation: 'remove' },
      );
    });
  });

  it('recovers package and exact-release 404s from the Registry-pinned Index', async () => {
    mockedRegistry.query.mockResolvedValue({
      kind: 'latest-package',
      projection: packageProjection,
    });
    const packageView = renderPage(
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

    mockedRegistry.query.mockResolvedValue({
      kind: 'exact-release',
      projection: exactProjection,
    });
    renderPage(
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
    mockedRegistry.query.mockResolvedValue({
      kind: 'not-found',
      resource: 'package',
    });
    renderPage(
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

  it('drops a late Registry result after the directory route query changes', async () => {
    let resolveFirst!: (value: unknown) => void;
    let resolveSecond!: (value: unknown) => void;
    mockedRegistry.query.mockImplementation((
      registryQuery: { query: { data?: { type?: string } } },
    ) => (
      registryQuery.query.data?.type === 'dlc'
        ? new Promise((resolve) => {
          resolveSecond = resolve;
        })
        : new Promise((resolve) => {
          resolveFirst = resolve;
        })
    ));
    const view = renderPage(
      <ConsumerDirectoryPage
        initialProjection={consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.alpha', 'Alpha', '1.0.0'),
        )}
      />,
    );
    view.rerender(
      <NuqsTestingAdapter searchParams="type=dlc" hasMemory>
        <ConsumerDirectoryPage
          initialProjection={consumerDirectoryPageCodec.encode(
            directoryPage('dlc:daoyuan.server_beta', 'Server Beta', '1.0.0'),
          )}
        />
      </NuqsTestingAdapter>,
    );
    await waitFor(() => {
      expect(mockedRegistry.query).toHaveBeenCalledWith(
        expect.objectContaining({
          query: expect.objectContaining({ data: expect.objectContaining({ type: 'dlc' }) }),
        }),
      );
    });
    await act(async () => {
      resolveSecond({
        kind: 'directory',
        projection: consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.registry_beta', 'Registry Beta', '2.0.0'),
        ),
      });
    });
    expect(screen.getByRole('heading', { name: /^Registry Beta/ }))
      .toBeInTheDocument();

    await act(async () => {
      resolveFirst({
        kind: 'directory',
        projection: consumerDirectoryPageCodec.encode(
          directoryPage('dlc:daoyuan.late_alpha', 'Late Alpha', '3.0.0'),
        ),
      });
    });
    expect(screen.getByRole('heading', { name: /^Registry Beta/ }))
      .toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Late Alpha/ }))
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
    mockedRegistry.query.mockResolvedValue(result);
    renderPage(<ConsumerNotFoundRecovery />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    });
  });
});
