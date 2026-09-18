/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { useDocumentShuffleSeed } from '@daoyuan/ui/use-document-shuffle-seed';

import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';

import { ConsumerPackageDirectory } from './ConsumerPackageDirectory';

// seed 的 null → uint32 生命周期由 useSyncExternalStore 的快照契约决定,这里
// 固定该边界,让测试能分别驱动「水合帧(pending)」与「seed 就绪后」两个状态。
vi.mock('@daoyuan/ui/use-document-shuffle-seed', () => ({
  useDocumentShuffleSeed: vi.fn<() => number | null>(),
}));

function mockSeed(seed: number | null) {
  vi.mocked(useDocumentShuffleSeed).mockReturnValue(seed);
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

async function renderDirectory(sort: 'random' | 'downloads') {
  const view = render(
    <ConsumerPackageDirectory
      items={items}
      layout="gallery"
      sort={sort}
      onSortChange={() => undefined}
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
  });

  it('keeps the reveal branch (skeleton with hidden grid) pending regardless of sort', async () => {
    mockSeed(null);
    await renderDirectory('downloads');

    // 下载量深链的水合帧与壳一致:骨架在,下载量等待文字不在,网格隐藏在 HTML 里。
    expect(screen.getByText('正在整理目录内容')).toBeInTheDocument();
    expect(screen.queryByText('正在读取下载量…')).not.toBeInTheDocument();
    expect(screen.queryByText('正在准备完整目录，可切换其他排序继续浏览。')).not.toBeInTheDocument();
    expect(screen.getByText('分支选择测试内容')).not.toBeVisible();
  });

  it('switches to the downloads wait state only after the order resolves', async () => {
    mockSeed(0x0bad_c0de);
    await renderDirectory('downloads');

    // 纯客户端挂载(seed 已存在)没有骨架,直接进入下载量等待态。
    expect(screen.queryByText('正在整理目录内容')).not.toBeInTheDocument();
    const waitStatus = screen.queryByRole('status') ?? screen.queryByRole('alert');
    expect(waitStatus).not.toBeNull();
  });

  it('drops the skeleton as soon as the order resolves on a downloads deep link', async () => {
    mockSeed(null);
    const view = await renderDirectory('downloads');
    expect(screen.getByText('正在整理目录内容')).toBeInTheDocument();

    mockSeed(0x0bad_c0de);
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

    expect(screen.queryByText('正在整理目录内容')).not.toBeInTheDocument();
    const waitStatus = screen.queryByRole('status') ?? screen.queryByRole('alert');
    expect(waitStatus).not.toBeNull();
  });

  it('keeps the reveal branch pending for the random default', async () => {
    mockSeed(null);
    await renderDirectory('random');

    expect(screen.getByText('正在整理目录内容')).toBeInTheDocument();
    expect(screen.getByText('分支选择测试内容')).not.toBeVisible();
  });
});
