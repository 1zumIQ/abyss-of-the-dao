/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { useDocumentShuffleSeed } from '@daoyuan/ui/use-document-shuffle-seed';

import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';

import { ConsumerPackageDirectory } from './ConsumerPackageDirectory';
import { usePackageDownloadCounts } from './use-package-download-counts';

// seed 的 null → uint32 生命周期由 useSyncExternalStore 的快照契约决定,这里
// 固定该边界,让测试能分别驱动「水合帧(pending)」与「seed 就绪后」两个状态。
vi.mock('@daoyuan/ui/use-document-shuffle-seed', () => ({
  useDocumentShuffleSeed: vi.fn<() => number | null>(),
}));
// 下载量读取有三种状态(未就绪 / 就绪 / 失败),各自对应不同的阻断与恢复路径,
// 因此在这里固定边界而不是依赖真实请求的结果。
vi.mock('./use-package-download-counts', () => ({
  usePackageDownloadCounts: vi.fn(),
}));

function mockSeed(seed: number | null) {
  vi.mocked(useDocumentShuffleSeed).mockReturnValue(seed);
}

function mockCounts(state: Readonly<{ ready?: number; failed?: boolean }> = {}) {
  vi.mocked(usePackageDownloadCounts).mockReturnValue({
    counts: state.ready === undefined ? null : new Map([[items[0].packageId, state.ready]]),
    failed: state.failed ?? false,
    retry: () => undefined,
  });
}

const items: PublicPackageListItemV1[] = [{
  packageId: 'dlc:daoyuan.branch_selection',
  type: 'dlc',
  publisher: null,
  thumbnail: {
    url: 'https://directory.example/card.svg',
    width: 400,
    height: 600,
    blurDataURL: 'data:image/webp;base64,UklGRjAAAABXRUJQVlA4ICQAAABQAQCdASoIAAgAAUAmJQBOgDEIAP7udn3Sfqf6Lw7ubr0rAAA=',
  },
  latestRelease: {
    version: '1.0.0',
    displayName: '分支选择测试内容',
    summary: '覆盖下载量深链水合帧的目录条目。',
    tags: [],
    publishedAt: '2026-09-18T00:00:00.000Z',
  },
} as PublicPackageListItemV1];

type CollectionState = Readonly<{ loading?: boolean; failed?: boolean }>;

async function renderDirectory(
  sort: 'random' | 'downloads' | 'latest',
  collection: CollectionState = {},
) {
  const view = render(
    <ConsumerPackageDirectory
      items={items}
      layout="gallery"
      sort={sort}
      onSortChange={() => undefined}
      collectionLoading={collection.loading ?? false}
      collectionFailed={collection.failed ?? false}
      title="目录内容"
      titleId="workshop-directory-title"
    />,
  );
  // 隐藏网格也真实挂载(masonry 虚拟化器的微任务更新需要在 act 内沉降)。
  await flushPendingUpdates();
  return view;
}

describe('consumer package directory branch selection', () => {
  afterEach(() => {
    vi.mocked(useDocumentShuffleSeed).mockReset();
    vi.mocked(usePackageDownloadCounts).mockReset();
  });

  it('keeps the loading skeleton (and hides the grid) on a downloads deep link, with the shell copy', async () => {
    mockSeed(null);
    mockCounts();
    await renderDirectory('downloads');

    // 水合帧与 ISR 壳一致:骨架在、网格隐藏在 HTML 里,通告文案不含排序相关的等待原因。
    expect(screen.getByText('正在整理目录内容')).toBeInTheDocument();
    expect(screen.queryByText('正在读取下载量…')).not.toBeInTheDocument();
    expect(screen.getByText('分支选择测试内容')).not.toBeVisible();
  });

  it('keeps the skeleton with the download-counts reason while the counts load', async () => {
    mockSeed(0x0bad_c0de);
    mockCounts();
    await renderDirectory('downloads');

    // 阻断原因换成了读取下载量,但表达方式仍是同一段加载动画,网格继续隐藏。
    expect(screen.getByText('正在读取下载量…')).toBeInTheDocument();
    expect(screen.getByText('分支选择测试内容')).not.toBeVisible();
  });

  it('reveals the grid through the same animation once the counts arrive', async () => {
    mockSeed(0x0bad_c0de);
    mockCounts();
    const view = await renderDirectory('downloads');
    expect(screen.getByText('分支选择测试内容')).not.toBeVisible();

    mockCounts({ ready: 12 });
    view.rerender(
      <ConsumerPackageDirectory
        items={items}
        layout="gallery"
        sort="downloads"
        onSortChange={() => undefined}
        title="目录内容"
        titleId="workshop-directory-title"
      />,
    );
    await flushPendingUpdates();

    // 解除阻断走的是同一次揭示:网格可见,骨架转入退出状态(仍在 DOM、aria-hidden)。
    expect(screen.getByText('分支选择测试内容')).toBeVisible();
    expect(screen.getByText('正在整理目录内容')).toBeInTheDocument();
  });

  it('keeps a visible retry instead of the skeleton when the counts fail', async () => {
    mockSeed(0x0bad_c0de);
    mockCounts({ failed: true });
    await renderDirectory('downloads');

    // 失败不是加载态:仍然是可见的 alert 与重试入口,不套加载动画。
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByRole('button', { name: '重试下载量' })).toBeVisible();
    expect(screen.queryByText('正在整理目录内容')).not.toBeInTheDocument();
  });

  it('keeps the reveal branch pending for the random default', async () => {
    mockSeed(null);
    mockCounts({ ready: 12 });
    await renderDirectory('random');

    expect(screen.getByText('正在整理目录内容')).toBeInTheDocument();
    expect(screen.getByText('分支选择测试内容')).not.toBeVisible();
  });

  it('keeps the skeleton while the random collection is still walking, even with the seed ready', async () => {
    mockSeed(0x0bad_c0de);
    mockCounts({ ready: 12 });
    await renderDirectory('random', { loading: true });

    // 稳定随机在完整集合上才是最终排列:续读会把新条目插到可见卡片之前,所以
    // seed 就绪不足以揭示——这段等待与 seed 等待共用同一次揭示。
    expect(screen.getByText('正在整理目录内容')).toBeInTheDocument();
    expect(screen.getByText('分支选择测试内容')).not.toBeVisible();
  });

  it('reveals the random collection through the same animation once the walk completes', async () => {
    mockSeed(0x0bad_c0de);
    mockCounts({ ready: 12 });
    const view = await renderDirectory('random', { loading: true });
    expect(screen.getByText('分支选择测试内容')).not.toBeVisible();

    view.rerender(
      <ConsumerPackageDirectory
        items={items}
        layout="gallery"
        sort="random"
        onSortChange={() => undefined}
        title="目录内容"
        titleId="workshop-directory-title"
      />,
    );
    await flushPendingUpdates();

    expect(screen.getByText('分支选择测试内容')).toBeVisible();
    expect(screen.getByText('正在整理目录内容')).toBeInTheDocument();
  });

  it('reveals the random collection it has when the walk fails', async () => {
    mockSeed(0x0bad_c0de);
    mockCounts({ ready: 12 });
    await renderDirectory('random', { failed: true });

    // 失败不是加载态:随机对部分集合完全可用,揭示已读到的条目并保留下方的重试。
    expect(screen.queryByText('正在整理目录内容')).not.toBeInTheDocument();
    expect(screen.getByText('分支选择测试内容')).toBeVisible();
  });

  it('keeps the random gate while the download counts fail', async () => {
    mockSeed(0x0bad_c0de);
    mockCounts({ failed: true });
    await renderDirectory('random', { loading: true });

    // 随机排序不消费下载量计数:计数失败与集合是否到齐无关,不得旁路这道门控。
    expect(screen.getByText('正在整理目录内容')).toBeInTheDocument();
    expect(screen.getByText('分支选择测试内容')).not.toBeVisible();
  });

  it('reveals the latest order as soon as the seed is ready, collection or not', async () => {
    mockSeed(0x0bad_c0de);
    mockCounts({ ready: 12 });
    await renderDirectory('latest', { loading: true });

    // Registry 顺序只往末尾追加,首屏永不重排,不需要等集合到齐。
    expect(screen.queryByText('正在整理目录内容')).not.toBeInTheDocument();
    expect(screen.getByText('分支选择测试内容')).toBeVisible();
  });
});
