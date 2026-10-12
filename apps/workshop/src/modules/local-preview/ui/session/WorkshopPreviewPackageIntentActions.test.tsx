/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConsumerDirectoryItemV1 } from '@/modules/registry/domain';

import type {
  WorkshopPreviewPackageSelection,
} from './package-selection';
import {
  DirectoryPackageIntentAction,
  DirectoryPackageIntentStatus,
  ExactReleaseIntentActions,
  PackageIntentRegistryStatus,
} from './WorkshopPreviewPackageIntentActions';

import { WorkshopNoticeRegion } from '@/modules/shell/ui/WorkshopNotice';

const renderWithNotices = (ui: Parameters<typeof render>[0]) => render(ui, { wrapper: WorkshopNoticeRegion });

const mockedPreview = vi.hoisted(() => ({
  setPackageIntent: vi.fn(),
  value: {} as Record<string, unknown>,
}));

vi.mock('@/modules/local-preview/ui/session/WorkshopPreviewProvider', () => ({
  useWorkshopPreviewPackage: (packageId: string) => {
    const value = mockedPreview.value as {
      commandState: {
        lastIntent: unknown | null;
        status: 'idle' | 'pending' | 'failed';
        successToken: number;
      };
      selection: WorkshopPreviewPackageSelection;
    };
    return {
      command: {
        execute: (intent: unknown) => mockedPreview.setPackageIntent(
          packageId,
          intent,
        ),
        retry: () => value.commandState.lastIntent === null
          ? Promise.resolve(false)
          : mockedPreview.setPackageIntent(
            packageId,
            value.commandState.lastIntent,
          ),
        state: value.commandState,
      },
      selection: value.selection,
    };
  },
}));

const packageId = 'dlc:daoyuan.actions';
const item: ConsumerDirectoryItemV1 = {
  packageId,
  type: 'dlc',
  publisher: null,
  thumbnail: null,
  latestRelease: {
    version: '3.0.0',
    displayName: 'Actions Fixture',
    summary: 'Actions fixture summary',
    tags: ['utility'],
    publishedAt: '2026-07-20T00:00:00.000Z',
  },
  recentAvailableVersions: ['3.0.0', '2.0.0', '1.0.0'],
};

const exactReleaseProps = {
  packageId,
  version: '2.0.0',
  availability: 'available' as const,
  interactive: true,
};

function packageSelection(overrides: Readonly<{
  actual?: string | null;
  actualMember?: boolean;
  proposed?: string | null;
  proposedMember?: boolean;
  hardPinned?: boolean;
  intent?: WorkshopPreviewPackageSelection['intent'];
  unsupportedCard?: boolean;
}> = {}): WorkshopPreviewPackageSelection {
  const actual = overrides.actual ?? null;
  const proposed = overrides.proposed ?? null;
  const actualMember = overrides.actualMember ?? (actual !== null);
  const proposedMember = overrides.proposedMember ?? (proposed !== null);
  return Object.freeze({
    actualVersion: actualMember ? actual : null,
    proposedVersion: proposedMember ? proposed : null,
    actual: actualMember,
    proposed: proposedMember,
    hardPinned: overrides.hardPinned ?? false,
    intent: overrides.intent ?? null,
    unsupportedCard: overrides.unsupportedCard ?? false,
  });
}

/** 卡片真实组合:状态在操作区下方,仅在持有实质信息时渲染;两者共享命令状态。 */
function DirectoryCard({ interactive }: Readonly<{ interactive: boolean }>) {
  return (
    <>
      <DirectoryPackageIntentStatus item={item} />
      <DirectoryPackageIntentAction item={item} interactive={interactive} />
    </>
  );
}

describe('consumer package intent actions', () => {
  beforeEach(() => {
    mockedPreview.setPackageIntent.mockReset();
    mockedPreview.setPackageIntent.mockResolvedValue(true);
    mockedPreview.value = {
      commandState: {
        lastIntent: null,
        status: 'idle',
        successToken: 0,
      },
      selection: packageSelection(),
    };
  });

  it.each([false, true])('offers an explicit update for an older installed version (pinned: %s)', async (hardPinned) => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        actual: '1.0.0',
        proposed: '1.0.0',
        hardPinned,
        intent: hardPinned ? { operation: 'pin', version: '1.0.0' } : null,
      }),
    };
    renderWithNotices(<DirectoryCard interactive />);

    expect(screen.queryByTitle(/已固定版本/) !== null).toBe(hardPinned);

    expect(screen.getByRole('status')).toHaveAccessibleName(/已安装 v1\.0\.0/);
    const update = screen.getByRole('button', { name: '更新' });
    expect(update).toBeEnabled();
    expect(screen.getByRole('button', { name: '卸载' })).toBeEnabled();
    if (hardPinned) expect(screen.getByRole('button', { name: '取消固定' })).toBeEnabled();
    fireEvent.click(update);
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'pin', version: '3.0.0' },
    ));
  });

  it.each([
    { actual: '3.0.0', proposed: '3.0.0' },
    { actual: '10.0.0', proposed: '10.0.0' },
    { actual: '1.0.0', proposed: '2.0.0' },
    { actual: '1.0.0', proposedMember: false },
    { actualMember: true, proposedMember: true },
    { proposed: '1.0.0' },
  ])('does not offer an update for a non-upgradable selection: %j', (selection) => {
    mockedPreview.value = { ...mockedPreview.value, selection: packageSelection(selection) };
    renderWithNotices(<DirectoryCard interactive />);
    expect(screen.queryByRole('button', { name: /更新/ })).not.toBeInTheDocument();
  });

  it.each(['pending', 'unsupported', 'read-only'])('disables updates while %s', (gate) => {
    mockedPreview.value = {
      ...mockedPreview.value,
      commandState: {
        lastIntent: null,
        status: gate === 'pending' ? 'pending' : 'idle',
        successToken: 0,
      },
      selection: packageSelection({
        actual: '1.0.0', proposed: '1.0.0', unsupportedCard: gate === 'unsupported',
      }),
    };
    renderWithNotices(<DirectoryCard interactive={gate !== 'read-only'} />);
    expect(screen.getByRole('button', { name: '更新' })).toBeDisabled();
  });

  it('keeps directory + unlocked and exact pin paths separate', async () => {
    renderWithNotices(<DirectoryCard interactive />);

    fireEvent.click(screen.getByRole('button', { name: '安装' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'add-unlocked' },
    ));
    fireEvent.change(screen.getByLabelText('固定 Actions Fixture 的版本'), {
      target: { value: '2.0.0' },
    });
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'pin', version: '2.0.0' },
    ));
    expect(screen.getAllByRole('option')).toHaveLength(4);
  });

  it.each([
    [{ proposed: '3.0.0', intent: { operation: 'add-unlocked', version: null } }, '取消', 'clear', '将安装'],
    [{ proposed: '2.0.0', hardPinned: true, intent: { operation: 'pin', version: '2.0.0' } }, '取消', 'clear', '将安装'],
    [{ actual: '3.0.0', proposed: '3.0.0' }, '卸载', 'remove', '已安装'],
    [{ actual: '3.0.0', proposedMember: false, intent: { operation: 'remove', version: null } }, '撤销卸载', 'clear', '将卸载'],
  ] as const)('runs the directory %s action: %s', async (selection, label, operation, status) => {
    mockedPreview.value = { ...mockedPreview.value, selection: packageSelection(selection) };
    renderWithNotices(<DirectoryCard interactive />);
    expect(screen.getByRole('status')).toHaveAccessibleName(new RegExp(status));
    const action = screen.getByRole('button', { name: label });
    expect(screen.getByRole('group', { name: 'Actions Fixture 安装方案' }))
      .toContainElement(action);
    if (label === '撤销卸载') {
      expect(screen.queryByRole('button', { name: /^(取消|卸载)$/ })).not.toBeInTheDocument();
    }
    fireEvent.click(action);
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId, { operation },
    ));
  });

  it.each([
    [{}, '安装', { operation: 'pin', version: '2.0.0' }],
    [{ actual: '1.0.0', proposed: '1.0.0' }, '切换版本', { operation: 'pin', version: '2.0.0' }],
    [{ actual: '2.0.0', proposed: '2.0.0' }, '固定此版本', { operation: 'pin', version: '2.0.0' }],
    [{ proposed: '2.0.0', hardPinned: true, intent: { operation: 'pin', version: '2.0.0' } }, '取消固定', { operation: 'add-unlocked' }],
    [{ actual: '2.0.0', proposed: '2.0.0', hardPinned: true, intent: { operation: 'pin', version: '2.0.0' } }, '取消固定', { operation: 'clear' }],
  ] as const)('runs the exact-release %s action: %s', async (selection, label, intent) => {
    mockedPreview.value = { ...mockedPreview.value, selection: packageSelection(selection) };
    renderWithNotices(<ExactReleaseIntentActions {...exactReleaseProps} />);
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: label }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(packageId, intent));
  });

  it('retains the installed exact release without creating a hard pin', async () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        actual: '2.0.0',
        proposedMember: false,
        intent: { operation: 'remove', version: null },
      }),
    };
    const view = renderWithNotices(
      <ExactReleaseIntentActions {...exactReleaseProps} />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('将卸载');
    fireEvent.click(screen.getByRole('button', { name: '撤销卸载' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'clear' },
    ));
    expect(mockedPreview.setPackageIntent).not.toHaveBeenCalledWith(
      packageId,
      { operation: 'pin', version: '2.0.0' },
    );

    view.rerender(
      <ExactReleaseIntentActions {...exactReleaseProps} version="3.0.0" />,
    );
    expect(screen.getByRole('button', { name: '撤销卸载' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '切换版本' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenLastCalledWith(
      packageId,
      { operation: 'pin', version: '3.0.0' },
    ));
  });

  it('cancels a planned install from the exact release page', async () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        proposed: '2.0.0',
        intent: { operation: 'pin', version: '2.0.0' },
      }),
    };
    renderWithNotices(
      <ExactReleaseIntentActions {...exactReleaseProps} />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('将安装 v2.0.0');
    fireEvent.click(screen.getByRole('button', { name: '取消安装' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'clear' },
    ));
  });

  it('keeps yanked releases readonly except for uninstalling an actual install', async () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ actual: '1.0.0', proposed: '1.0.0' }),
    };
    renderWithNotices(
      <ExactReleaseIntentActions {...exactReleaseProps} version="1.0.0" availability="yanked" />,
    );

    expect(screen.getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '卸载' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'remove' },
    ));
  });

  it('retains a removed actual release even after it is yanked', async () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        actual: '1.0.0',
        proposedMember: false,
        intent: { operation: 'remove', version: null },
      }),
    };
    renderWithNotices(
      <ExactReleaseIntentActions {...exactReleaseProps} version="1.0.0" availability="yanked" />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('将卸载');
    fireEvent.click(screen.getByRole('button', { name: '撤销卸载' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'clear' },
    ));
  });

  it('offers no action for an uninstalled yanked release', () => {
    renderWithNotices(
      <ExactReleaseIntentActions {...exactReleaseProps} version="1.0.0" availability="yanked" />,
    );

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('blocks unsupported-card candidates while keeping actual removal available', () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        actual: '1.0.0',
        proposed: '1.0.0',
        unsupportedCard: true,
      }),
    };
    const view = renderWithNotices(
      <ExactReleaseIntentActions {...exactReleaseProps} />,
    );
    expect(screen.getByRole('button', { name: '切换版本' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '卸载' })).toBeEnabled();
    expect(screen.getByText(/当前角色卡版本暂不支持安装扩展/))
      .toBeInTheDocument();

    view.rerender(
      <ExactReleaseIntentActions {...exactReleaseProps} version="1.0.0" availability="yanked" />,
    );
    expect(screen.getByRole('button', { name: '卸载' })).toBeEnabled();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('keeps installation information in status text and reserves buttons for actions', () => {
    const view = renderWithNotices(<DirectoryCard interactive />);

    // 未安装:可用的「安装」按钮已表达状态,不再渲染状态行。
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '安装' })).toBeEnabled();

    // 已安装版本由状态行表达;按钮只保留可执行的动作。
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ actual: '3.0.0', proposed: '3.0.0' }),
    };
    view.rerender(<DirectoryCard interactive />);
    expect(screen.getByRole('status')).toHaveTextContent('已安装');
    expect(screen.queryByRole('button', { name: '已安装' })).not.toBeInTheDocument();

    // 复合方案(切换/卸载)不被按钮完整表达,状态行保留完整文案。
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ actual: '2.0.0', proposed: '3.0.0' }),
    };
    view.rerender(<DirectoryCard interactive />);
    expect(screen.getByRole('status'))
      .toHaveAccessibleName('已安装 v2.0.0，将切换到 v3.0.0');
  });

  it('shows only the unsupported-card note without the redundant 未安装 prefix', () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ unsupportedCard: true }),
    };
    renderWithNotices(<DirectoryCard interactive />);

    const status = screen.getByRole('status');
    expect(status)
      .toHaveAccessibleName('当前角色卡版本暂不支持安装扩展');
    expect(status).not.toHaveTextContent('未安装');
    expect(screen.getByRole('button', { name: '安装' })).toBeDisabled();
  });

  it.each(['available', 'yanked'] as const)(
    'keeps the %s release status while its action is busy',
    (availability) => {
      mockedPreview.value = {
        ...mockedPreview.value,
        selection: packageSelection({ actual: '1.0.0', proposed: '1.0.0' }),
        commandState: {
          lastIntent: { operation: 'remove' },
          status: 'pending',
          successToken: 0,
        },
      };
      renderWithNotices(
        <ExactReleaseIntentActions {...exactReleaseProps} availability={availability} />,
      );

      const action = screen.getByRole('button', {
        name: availability === 'available' ? '切换版本' : '卸载',
      });
      expect(action).toBeDisabled();
      expect(action).toHaveAttribute('aria-busy', 'true');
      expect(action).toHaveAccessibleDescription('正在更新安装方案');
      expect(screen.getByRole('status')).toHaveTextContent('已安装');
      expect(screen.getByRole('status')).not.toHaveTextContent('正在更新');
    },
  );

  it('explains an expired readonly snapshot without offering a retry command', () => {
    const onRetry = vi.fn();
    renderWithNotices(
      <PackageIntentRegistryStatus
        failureCategory="unknown"
        interactive={false}
        onRetry={onRetry}
        status="ready"
      />,
    );

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('已过期');
    expect(status).toHaveTextContent('请刷新页面后再调整安装方案。');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('describes ordinary registry loading without asking to enable JavaScript', () => {
    renderWithNotices(
      <PackageIntentRegistryStatus
        failureCategory="unknown"
        interactive={false}
        onRetry={vi.fn()}
        status="loading"
      />,
    );

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('正在加载');
    expect(status).not.toHaveTextContent('JavaScript');
  });

  it('dismisses loading manually or automatically without hiding subsequent failures', () => {
    vi.useFakeTimers();
    try {
      const props = { failureCategory: 'unknown' as const, interactive: false, onRetry: vi.fn() };
      const view = renderWithNotices(<PackageIntentRegistryStatus {...props} status="loading" />);
      fireEvent.click(screen.getByRole('button', { name: '关闭提示' }));
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      view.rerender(<PackageIntentRegistryStatus {...props} status="failed" />);
      expect(screen.getByRole('alert')).toBeInTheDocument();
      view.rerender(<PackageIntentRegistryStatus {...props} status="loading" />);
      act(() => { vi.advanceTimersByTime(6500); });
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      view.rerender(<PackageIntentRegistryStatus {...props} interactive status="ready" />);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });

  it('offers JavaScript guidance in the server-rendered noscript fallback', () => {
    const markup = renderToStaticMarkup(
      <PackageIntentRegistryStatus
        failureCategory="unknown"
        interactive={false}
        onRetry={vi.fn()}
        status="loading"
      />,
    );
    const document = new DOMParser().parseFromString(`<html><body>${markup}</body></html>`, 'text/html');
    const guidance = within(document.body).getByText(/启用 JavaScript/u);

    expect(guidance.closest('noscript')).not.toBeNull();
  });

  it('keeps a classified integrity failure and offers the shared retry action', () => {
    const onRetry = vi.fn();
    renderWithNotices(
      <PackageIntentRegistryStatus
        failureCategory="integrity"
        failureId="e34c4d4a-44fe-4396-b124-946c000d6f26"
        interactive={false}
        onRetry={onRetry}
        status="failed"
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('公开目录内容校验未通过');
    expect(alert).toHaveTextContent('e34c4d4a-44fe-4396-b124-946c000d6f26');
    expect(alert).toHaveTextContent('安装调整已暂停');
    const retry = screen.getByRole('button', { name: '重试公开目录' });
    expect(retry).toHaveAttribute('title', '重试公开目录');
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it.each([
    [{ operation: 'add-unlocked', version: null }, /自动选择版本/],
    [{ operation: 'pin', version: '2.0.0' }, /版本待确认/],
  ] as const)('keeps an unresolved %s proposal visible without inventing a version', (intent, label) => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ proposedMember: true, intent }),
    };
    renderWithNotices(<DirectoryCard interactive />);
    expect(screen.getByRole('status')).toHaveAccessibleName(label);
    expect(screen.queryByRole('button', { name: '安装' })).not.toBeInTheDocument();
  });
});
