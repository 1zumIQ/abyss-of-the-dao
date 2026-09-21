// @vitest-environment jsdom

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ComponentProps, ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';

import type { WorkshopAuthoringDashboardPackageV1 } from '@/modules/authoring/domain';
import { createUnprovisionedAuthoringDashboard } from '@/modules/authoring/domain';

const navigation = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
}));

const packageApi = vi.hoisted(() => ({
  createNextVersionDraft: vi.fn(),
  createRejectedRevision: vi.fn(),
  deleteUnpublishedPackage: vi.fn(),
  getSubmissionRejection: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => navigation,
}));
vi.mock('next/link', () => ({
  default: ({
    children,
    prefetch: _prefetch,
    ...props
  }: ComponentProps<'a'> & { prefetch?: boolean | null }) => (
    <a data-next-link="" {...props}>{children}</a>
  ),
}));

const mockedImage = vi.hoisted(() => ({
  props: null as Readonly<Record<string, unknown>> | null,
}));

vi.mock('#workshop/image-components', () => ({
  ThumbnailImage: (props: Readonly<Record<string, unknown>>) => {
    mockedImage.props = props;
    const source = props.source as { url: string };
    return (
      <span
        data-testid="dashboard-thumbnail"
        data-source={source.url}
      />
    );
  },
}));

vi.mock('../api/packages', () => packageApi);

let AuthoringDashboard: typeof import('./AuthoringDashboard').AuthoringDashboard;
let hasTransientDashboardStage:
  typeof import('./AuthoringDashboard').hasTransientDashboardStage;
let authoringDashboardRefreshInterval:
  typeof import('./AuthoringDashboard').authoringDashboardRefreshInterval;

beforeAll(async () => {
  ({
    AuthoringDashboard,
    authoringDashboardRefreshInterval,
    hasTransientDashboardStage,
  } = await import('./AuthoringDashboard'));
});

function dashboardPackage(
  overrides: Partial<WorkshopAuthoringDashboardPackageV1>,
): WorkshopAuthoringDashboardPackageV1 {
  return {
    packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39003',
    packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow',
    packageType: 'mod',
    createdByProfileId: null,
    slug: 'snow',
    displayName: '雪景增强',
    stage: 'draft',
    version: '1.0.0',
    isReadOnly: false,
    removedAt: null,
    latestRelease: null,
    latestRejection: null,
    thumbnailPreview: null,
    actions: [{ kind: 'edit', draftId: '019b1022-8a8e-7a86-96e8-3d458ac39004' }],
    lastChangedAt: '2026-07-19T01:00:00.000Z',
    ...overrides,
  };
}

function deferred<Value>() {
  let resolve!: (value: Value | PromiseLike<Value>) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

beforeEach(() => {
  mockedImage.props = null;
  navigation.push.mockReset();
  navigation.refresh.mockReset();
  packageApi.createNextVersionDraft.mockReset();
  packageApi.createRejectedRevision.mockReset();
  packageApi.deleteUnpublishedPackage.mockReset();
  packageApi.getSubmissionRejection.mockReset();
});

describe('AuthoringDashboard', () => {
  it.each([
    'validating',
    'approved',
    'publishing',
  ] as const)('polls only while a package is in the %s machine stage', (stage) => {
    expect(hasTransientDashboardStage({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [dashboardPackage({ stage })],
    })).toBe(true);
    const interval = authoringDashboardRefreshInterval({
      ...createUnprovisionedAuthoringDashboard(),
      packages: [dashboardPackage({ stage })],
    });
    // Each poll reloads every Draft and pending Submission payload; the cadence
    // is pinned so a future edit cannot silently reintroduce a 5-second reload.
    expect(interval).toBe(30_000);
    const stable = {
      ...createUnprovisionedAuthoringDashboard(),
      packages: [dashboardPackage({ stage: 'draft' })],
    };
    expect(hasTransientDashboardStage(stable)).toBe(false);
    expect(authoringDashboardRefreshInterval(stable)).toBe(0);
    expect(authoringDashboardRefreshInterval(undefined)).toBe(0);
  });

  it('renders the overview with clickable stats, quota meters and package rows', () => {
    const emptyDashboard = createUnprovisionedAuthoringDashboard();
    const dashboard = {
      ...emptyDashboard,
      usage: {
        ...emptyDashboard.usage,
        unpublishedPrivateBlobBytes: 3 * 1024 * 1024,
        privateBlobReservedBytes: 10 * 1024 * 1024,
        privateBlobUsedBytes: 13 * 1024 * 1024,
      },
      packages: [
        dashboardPackage({}),
        dashboardPackage({
          packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39005',
          packageId: 'dlc:daoyuan.official',
          packageType: 'dlc',
          createdByProfileId: '019b1022-8a8e-7a86-96e8-3d458ac39002',
          slug: 'official',
          displayName: '官方扩展',
          stage: 'rejected',
          isReadOnly: true,
          actions: [{ kind: 'revise', submissionId: '019b1022-8a8e-7a86-96e8-3d458ac39006' }],
          latestRejection: {
            reasonExcerpt: '简介需要补充安装说明。',
            decidedAt: '2026-07-18T01:00:00.000Z',
          },
        }),
      ],
    };

    const markup = renderToStaticMarkup(<AuthoringDashboard dashboard={dashboard} />);

    expect(markup).toContain('创作中心');
    expect(markup).toContain('新建作品');
    expect(markup).toContain('>MOD</span>');
    expect(markup).toContain('>DLC</span>');
    expect(markup).toContain('草稿中');
    expect(markup).toContain('审核中');
    expect(markup).toContain('已发布');
    expect(markup).toContain('aria-pressed');
    expect(markup).toContain('data-workshop-surface="workspace"');
    expect(markup).toContain('未发布内容');
    expect(markup).toContain('图片空间');
    expect(markup).toContain('图片空间明细');
    expect(markup).toContain('已保存图片');
    expect(markup).toContain('上传暂占空间');
    expect(markup).toContain('雪景增强');
    expect(markup).toContain('作品名称 / 作品编号');
    expect(markup).toContain('正式版本');
    expect(markup).toContain('>v1.0.0</span>');
    expect(markup).toContain('>正式</span><strong>未发布</strong>');
    expect(markup).not.toContain('草稿 v1.0.0');
    expect(markup).toContain('更新时间');
    expect(markup).toContain('复制作品编号');
    expect(markup).toContain('发布进度：草稿');
    expect(markup).toContain('编辑草稿');
    expect(markup).toContain('提交审核');
    expect(markup).toContain('发布上线');
    expect(markup).toContain('mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow');
    expect(markup).toContain('官方 DLC');
    expect(markup).toContain('只读');
    expect(markup).toContain('已驳回');
    expect(markup).toContain('简介需要补充安装说明。');
    expect(markup).toContain('处理驳回');
    expect(markup).toContain('官方扩展 的更多操作');
    expect(markup).not.toContain('创建者审计');
    expect(markup).not.toContain('discordSubjectKey');
    expect(markup).not.toContain('lastKnownDisplayName');
  });

  it('renders the current version thumbnail through the authenticated preview path', () => {
    const draftId = '019b1022-8a8e-7a86-96e8-3d458ac39004';
    const assetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac3900f';
    render(
      <AuthoringDashboard
        dashboard={{
          ...createUnprovisionedAuthoringDashboard(),
          packages: [dashboardPackage({
            thumbnailPreview: {
              kind: 'draft_asset',
              draftId,
              assetId,
              contentVersion: 'f'.repeat(64),
            },
          })],
        }}
      />,
    );

    expect(screen.getByTestId('dashboard-thumbnail')).toHaveAttribute(
      'data-source',
      `/workshop/api/drafts/${draftId}/assets/${assetId}/preview/${'f'.repeat(64)}`,
    );
    expect(mockedImage.props).toMatchObject({
      alt: '',
      fill: true,
      unoptimized: true,
    });
    expect(renderToStaticMarkup(
      mockedImage.props?.fallback as ReactElement,
    )).toContain('雪');
  });

  it('hides removed packages by default and offers deletion only for unpublished drafts', () => {
    const dashboard = {
      ...createUnprovisionedAuthoringDashboard(),
      packages: [
        dashboardPackage({}),
        dashboardPackage({
          packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39007',
          packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.gone',
          slug: 'gone',
          displayName: '被移除的作品',
          stage: 'removed',
          removedAt: '2026-07-19T03:00:00.000Z',
          isReadOnly: true,
          actions: [],
          latestRelease: {
            releaseId: '019b1022-8a8e-7a86-96e8-3d458ac39008',
            version: '1.0.0',
            publishedAt: '2026-07-18T00:00:00.000Z',
          },
        }),
      ],
    };

    const markup = renderToStaticMarkup(<AuthoringDashboard dashboard={dashboard} />);

    expect(markup).not.toContain('被移除的作品');
    expect(markup).toContain('雪景增强 的更多操作');
  });

  it('opens package actions in an accessible portal menu', async () => {
    const dashboard = {
      ...createUnprovisionedAuthoringDashboard(),
      packages: [dashboardPackage({})],
    };

    render(<AuthoringDashboard dashboard={dashboard} />);

    const trigger = screen.getByRole('button', { name: '雪景增强 的更多操作' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    await flushPendingUpdates();

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: '查看公开页（尚未发布）' }))
      .toHaveAttribute('data-disabled');
    expect(screen.getByRole('menuitem', { name: '删除作品' }))
      .toBeInTheDocument();
  });

  it('closes a portaled delete confirmation when stale and keeps it closed on recovery', async () => {
    const dashboard = { ...createUnprovisionedAuthoringDashboard(), packages: [dashboardPackage({})] };
    const view = render(<AuthoringDashboard dashboard={dashboard} />);
    fireEvent.change(screen.getByRole('searchbox', { name: '搜索作品' }), { target: { value: '雪景' } });
    fireEvent.pointerDown(screen.getByRole('button', { name: '雪景增强 的更多操作' }), { button: 0, ctrlKey: false });
    await flushPendingUpdates();
    fireEvent.click(screen.getByRole('menuitem', { name: '删除作品' }));
    await flushPendingUpdates();
    expect(screen.getByRole('button', { name: '确认删除' })).toBeEnabled();
    view.rerender(<AuthoringDashboard actionsDisabled dashboard={dashboard} />);
    await flushPendingUpdates();
    expect(screen.queryByRole('button', { name: '确认删除' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '雪景增强 的更多操作' })).toBeDisabled();
    view.rerender(<AuthoringDashboard dashboard={dashboard} />);
    await flushPendingUpdates();
    expect(screen.queryByRole('button', { name: '确认删除' })).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: '搜索作品' })).toHaveValue('雪景');
    expect(packageApi.deleteUnpublishedPackage).not.toHaveBeenCalled();
  });

  it('uses client navigation for the primary package action', () => {
    render(
      <AuthoringDashboard
        dashboard={{
          ...createUnprovisionedAuthoringDashboard(),
          packages: [dashboardPackage({})],
        }}
      />,
    );

    expect(screen.getByRole('link', { name: '继续编辑' }))
      .toHaveAttribute('data-next-link');
  });

  it('opens a published package as an edit and restores the action after navigation starts', async () => {
    const nextDraftId = '019b1022-8a8e-7a86-96e8-3d458ac3900a';
    const created = deferred<{
      draftId: string;
    }>();
    packageApi.createNextVersionDraft.mockReturnValue(created.promise);
    render(
      <AuthoringDashboard
        dashboard={{
          ...createUnprovisionedAuthoringDashboard(),
          packages: [dashboardPackage({
            stage: 'published',
            isReadOnly: true,
            latestRelease: {
              releaseId: '019b1022-8a8e-7a86-96e8-3d458ac39008',
              version: '1.0.0',
              publishedAt: '2026-07-18T00:00:00.000Z',
            },
            actions: [{
              kind: 'next_version',
              packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39003',
            }],
          })],
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    expect(screen.getByRole('button', { name: '编辑' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '编辑' })).toHaveAttribute('aria-busy', 'true');
    expect(packageApi.createNextVersionDraft).toHaveBeenCalledWith(
      '019b1022-8a8e-7a86-96e8-3d458ac39003',
      expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
      ),
    );

    created.resolve({ draftId: nextDraftId });

    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith(
        `/workshop/drafts/${nextDraftId}/basic`,
      );
    });
    expect(screen.getByRole('button', { name: '编辑' })).toBeEnabled();
  });

  it('opens a rejected revision and restores the action after navigation starts', async () => {
    const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac39006';
    const nextDraftId = '019b1022-8a8e-7a86-96e8-3d458ac3900b';
    const created = deferred<{ draftId: string }>();
    packageApi.getSubmissionRejection.mockResolvedValue({
      revisionCasToken: `rejection_cas_v1_${'a'.repeat(43)}`,
    });
    packageApi.createRejectedRevision.mockReturnValue(created.promise);
    render(
      <AuthoringDashboard
        dashboard={{
          ...createUnprovisionedAuthoringDashboard(),
          packages: [dashboardPackage({
            stage: 'rejected',
            isReadOnly: true,
            latestRejection: {
              reasonExcerpt: '简介需要补充安装说明。',
              decidedAt: '2026-07-18T01:00:00.000Z',
            },
            actions: [{ kind: 'revise', submissionId }],
          })],
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '处理驳回' }));
    expect(screen.getByRole('button', { name: '处理驳回' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '处理驳回' })).toHaveAttribute('aria-busy', 'true');

    created.resolve({ draftId: nextDraftId });

    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith(
        `/workshop/drafts/${nextDraftId}/basic`,
      );
    });
    expect(screen.getByRole('button', { name: '处理驳回' })).toBeEnabled();
  });

  it('copies a package ID from its row', async () => {
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(
      <AuthoringDashboard
        dashboard={{
          ...createUnprovisionedAuthoringDashboard(),
          packages: [dashboardPackage({})],
        }}
      />,
    );

    const copyButton = screen.getByRole('button', { name: '复制作品编号' });
    fireEvent.click(copyButton);

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(
        'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.snow',
      );
    });
    expect(screen.getByRole('button', { name: '已复制' })).toBeInTheDocument();
  });

  it('filters packages from the compact view configuration menu', async () => {
    const dashboard = {
      ...createUnprovisionedAuthoringDashboard(),
      packages: [
        dashboardPackage({}),
        dashboardPackage({
          packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39009',
          packageId: 'dlc:daoyuan.official',
          packageType: 'dlc',
          slug: 'official',
          displayName: '官方扩展',
        }),
      ],
    };

    render(<AuthoringDashboard dashboard={dashboard} />);

    const trigger = screen.getByRole('button', {
      name: '筛选与排序，全部类型 / 全部状态 / 最近更新',
    });
    fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
    await flushPendingUpdates();
    fireEvent.click(screen.getByRole('menuitemradio', { name: '官方 DLC' }));
    await flushPendingUpdates();

    expect(screen.queryByText('雪景增强')).not.toBeInTheDocument();
    expect(screen.getByText('官方扩展')).toBeInTheDocument();
    expect(trigger).toHaveAccessibleName('筛选与排序，官方 DLC / 全部状态 / 最近更新');
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('renders the empty state with creation and directory links', () => {
    const markup = renderToStaticMarkup(
      <AuthoringDashboard dashboard={createUnprovisionedAuthoringDashboard()} />,
    );

    expect(markup).toContain('还没有作品');
    expect(markup).toContain('创建第一个 MOD');
    expect(markup).toContain('浏览公开目录');
  });
});
