/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConsumerDirectoryItemV2 } from '@/modules/registry/domain';

import {
  describePackageInstallState,
  presentDirectoryPackageInstall,
} from './package-install-model';
import type {
  WorkshopPreviewPackageSelection,
} from './package-selection';
import {
  DirectoryPackageIntentAction,
  DirectoryPackageIntentStatus,
  ExactReleaseIntentActions,
  PackageIntentRegistryStatus,
} from './WorkshopPreviewPackageIntentActions';

const mockedPreview = vi.hoisted(() => ({
  setPackageIntent: vi.fn(),
  value: {} as Record<string, unknown>,
}));

vi.mock('@/modules/local-preview/ui/session/WorkshopPreviewProvider', () => ({
  useWorkshopPreviewClient: () => ({
    actions: (mockedPreview.value as {
      actions: Record<string, unknown>;
    }).actions,
  }),
  useWorkshopPreviewPackageSelection: () => (
    (mockedPreview.value as {
      selection: WorkshopPreviewPackageSelection;
    }).selection
  ),
}));

const packageId = 'dlc:daoyuan.actions';
const item: ConsumerDirectoryItemV2 = {
  packageId,
  type: 'dlc',
  publisher: null,
  thumbnail: null,
  latestRelease: {
    version: '3.0.0',
    displayName: 'Actions Fixture',
    summary: 'Actions fixture summary',
    publishedAt: '2026-07-20T00:00:00.000Z',
  },
  recentAvailableVersions: ['3.0.0', '2.0.0', '1.0.0'],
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

/** 卡片真实组合:状态在标题行右端,操作区在底部;两者共享命令状态。 */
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
      actions: { setPackageIntent: mockedPreview.setPackageIntent },
      selection: packageSelection(),
    };
  });

  it('keeps directory + unlocked and exact pin paths separate', async () => {
    const view = render(<DirectoryCard interactive />);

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

    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ actual: '3.0.0', proposed: '3.0.0' }),
    };
    view.rerender(<DirectoryCard interactive />);
    expect(screen.getByRole('button', { name: '已安装 v3.0.0' })).toBeDisabled();

    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        actual: '3.0.0',
        proposedMember: false,
        intent: { operation: 'remove', version: null },
      }),
    };
    view.rerender(<DirectoryCard interactive />);
    fireEvent.click(screen.getByRole('button', { name: '撤销卸载' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenLastCalledWith(
      packageId,
      { operation: 'clear' },
    ));
  });

  it('offers a directory-level cancel for planned packages and uninstall for installed ones', async () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        proposed: '3.0.0',
        intent: { operation: 'add-unlocked', version: null },
      }),
    };
    const view = render(<DirectoryCard interactive />);

    expect(screen.getByRole('button', { name: '将安装 v3.0.0' })).toBeDisabled();
    const cancelInstall = screen.getByRole('button', { name: '取消安装' });
    expect(screen.getByRole('group', {
      name: 'Actions Fixture 安装方案',
    })).toContainElement(cancelInstall);
    fireEvent.click(cancelInstall);
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'clear' },
    ));

    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        proposed: '2.0.0',
        hardPinned: true,
        intent: { operation: 'pin', version: '2.0.0' },
      }),
    };
    view.rerender(<DirectoryCard interactive />);
    fireEvent.click(screen.getByRole('button', { name: '取消安装' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenLastCalledWith(
      packageId,
      { operation: 'clear' },
    ));

    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ actual: '3.0.0', proposed: '3.0.0' }),
    };
    view.rerender(<DirectoryCard interactive />);
    expect(screen.queryByRole('button', { name: '取消安装' }))
      .not.toBeInTheDocument();
    const uninstall = screen.getByRole('button', { name: '卸载' });
    expect(screen.getByRole('group', {
      name: 'Actions Fixture 安装方案',
    })).toContainElement(uninstall);
    fireEvent.click(uninstall);
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenLastCalledWith(
      packageId,
      { operation: 'remove' },
    ));

    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        actual: '3.0.0',
        proposedMember: false,
        intent: { operation: 'remove', version: null },
      }),
    };
    view.rerender(<DirectoryCard interactive />);
    expect(screen.queryByRole('button', { name: '取消安装' }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '卸载' }))
      .not.toBeInTheDocument();
  });

  it('offers exact install, switch, pin and unpin without a version menu', async () => {
    const view = render(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="2.0.0"
        availability="available"
        interactive
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '安装 v2.0.0' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'pin', version: '2.0.0' },
    ));
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ actual: '1.0.0', proposed: '1.0.0' }),
    };
    view.rerender(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="2.0.0"
        availability="available"
        interactive
      />,
    );
    expect(screen.getByRole('button', { name: '切换到 v2.0.0' }))
      .toBeInTheDocument();

    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({ actual: '2.0.0', proposed: '2.0.0' }),
    };
    view.rerender(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="2.0.0"
        availability="available"
        interactive
      />,
    );
    expect(screen.getByRole('button', { name: '固定此版本' }))
      .toBeInTheDocument();

    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        proposed: '2.0.0',
        hardPinned: true,
        intent: { operation: 'pin', version: '2.0.0' },
      }),
    };
    view.rerender(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="2.0.0"
        availability="available"
        interactive
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '取消固定' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'add-unlocked' },
    ));

    mockedPreview.value = {
      ...mockedPreview.value,
      selection: packageSelection({
        actual: '2.0.0',
        proposed: '2.0.0',
        hardPinned: true,
        intent: { operation: 'pin', version: '2.0.0' },
      }),
    };
    view.rerender(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="2.0.0"
        availability="available"
        interactive
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '取消固定' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenLastCalledWith(
      packageId,
      { operation: 'clear' },
    ));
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
    const view = render(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="2.0.0"
        availability="available"
        interactive
      />,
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
      <ExactReleaseIntentActions
        packageId={packageId}
        version="3.0.0"
        availability="available"
        interactive
      />,
    );
    expect(screen.getByRole('button', { name: '撤销卸载' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '切换到 v3.0.0' }));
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
    render(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="2.0.0"
        availability="available"
        interactive
      />,
    );

    expect(screen.getByRole('button', { name: '将安装 v2.0.0' })).toBeDisabled();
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
    render(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="1.0.0"
        availability="yanked"
        interactive
      />,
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
    render(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="1.0.0"
        availability="yanked"
        interactive
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('将卸载');
    fireEvent.click(screen.getByRole('button', { name: '撤销卸载' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'clear' },
    ));
  });

  it('offers no action for an uninstalled yanked release', () => {
    render(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="1.0.0"
        availability="yanked"
        interactive
      />,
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
    const view = render(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="2.0.0"
        availability="available"
        interactive
      />,
    );
    expect(screen.getByRole('button', { name: '切换到 v2.0.0' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '卸载' })).toBeEnabled();
    expect(screen.getByText(/当前角色卡版本暂不支持安装扩展/))
      .toBeInTheDocument();

    view.rerender(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="1.0.0"
        availability="yanked"
        interactive
      />,
    );
    expect(screen.getByRole('button', { name: '卸载' })).toBeEnabled();
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });

  it('keeps controls busy with an explicit pending announcement', async () => {
    let resolveIntent!: (succeeded: boolean) => void;
    mockedPreview.setPackageIntent.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        resolveIntent = resolve;
      }),
    );
    render(<DirectoryCard interactive />);

    const add = screen.getByRole('button', { name: '安装' });
    fireEvent.click(add);

    expect(screen.getByRole('status')).toHaveTextContent('正在更新安装方案…');
    expect(screen.getByRole('group', {
      name: 'Actions Fixture 安装方案',
    })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).not.toHaveAttribute('aria-busy');
    expect(add).toBeDisabled();
    expect(screen.getByLabelText('固定 Actions Fixture 的版本'))
      .toBeDisabled();

    await act(async () => resolveIntent(true));
    expect(screen.queryByText('正在更新安装方案…')).not.toBeInTheDocument();
  });

  it('treats a false command result as a local failure and retries its intent', async () => {
    mockedPreview.setPackageIntent
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    render(<DirectoryCard interactive />);

    fireEvent.click(screen.getByRole('button', { name: '安装' }));
    // 主按钮位本身变为「重试」,状态行不再提供独立重试按钮。
    const retry = await screen.findByRole('button', { name: '重试' });
    expect(screen.getByText('上次调整没有成功，可重试。')).toBeInTheDocument();

    fireEvent.click(retry);
    await waitFor(() => {
      expect(mockedPreview.setPackageIntent).toHaveBeenCalledTimes(2);
    });
    expect(mockedPreview.setPackageIntent).toHaveBeenNthCalledWith(
      1,
      packageId,
      { operation: 'add-unlocked' },
    );
    expect(mockedPreview.setPackageIntent).toHaveBeenNthCalledWith(
      2,
      packageId,
      { operation: 'add-unlocked' },
    );
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '重试' }))
        .not.toBeInTheDocument();
    });
  });

  it('retains a failed pin selection and clears it only after success', async () => {
    mockedPreview.setPackageIntent
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    render(<DirectoryCard interactive />);

    const select = screen.getByLabelText('固定 Actions Fixture 的版本');
    fireEvent.change(select, { target: { value: '2.0.0' } });
    await screen.findByRole('button', { name: '重试' });
    expect(select).toHaveValue('2.0.0');

    fireEvent.click(screen.getByRole('button', { name: '重试' }));
    // 成功后选择控件以新 token 重挂载,重新查询其复位值。
    await waitFor(() => {
      expect(screen.getByLabelText('固定 Actions Fixture 的版本'))
        .toHaveValue('');
    });
    expect(mockedPreview.setPackageIntent).toHaveBeenNthCalledWith(
      1,
      packageId,
      { operation: 'pin', version: '2.0.0' },
    );
    expect(mockedPreview.setPackageIntent).toHaveBeenNthCalledWith(
      2,
      packageId,
      { operation: 'pin', version: '2.0.0' },
    );
  });

  it('clears a failed pin selection after a different intent succeeds', async () => {
    mockedPreview.setPackageIntent
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    render(<DirectoryCard interactive />);

    const select = screen.getByLabelText('固定 Actions Fixture 的版本');
    fireEvent.change(select, { target: { value: '2.0.0' } });
    await screen.findByRole('button', { name: '重试' });
    expect(select).toHaveValue('2.0.0');

    // 重试占据主按钮位,自然主操作(自动选版安装)保留为次操作入口。
    fireEvent.click(screen.getByRole('button', { name: '安装' }));
    await waitFor(() => {
      expect(screen.getByLabelText('固定 Actions Fixture 的版本'))
        .toHaveValue('');
    });
    expect(mockedPreview.setPackageIntent).toHaveBeenLastCalledWith(
      packageId,
      { operation: 'add-unlocked' },
    );
  });

  it('explains an expired readonly snapshot without offering a retry command', () => {
    const onRetry = vi.fn();
    render(
      <PackageIntentRegistryStatus
        failureCategory="unknown"
        interactive={false}
        onRetry={onRetry}
        status="ready"
      />,
    );

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('目录快照已过期');
    expect(status).toHaveTextContent('请刷新页面后再调整安装方案。');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(onRetry).not.toHaveBeenCalled();
  });

  it('keeps the server-rendered loading copy truthful without JavaScript', () => {
    render(
      <PackageIntentRegistryStatus
        failureCategory="unknown"
        interactive={false}
        onRetry={vi.fn()}
        status="loading"
      />,
    );

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('当前目录内容可以浏览');
    expect(status).toHaveTextContent(
      '启用 JavaScript 后可检查并调整安装方案。',
    );
    expect(status).not.toHaveTextContent('正在');
    expect(status).not.toHaveTextContent('稍后');
  });

  it('keeps a classified integrity failure and offers the shared retry action', () => {
    const onRetry = vi.fn();
    render(
      <PackageIntentRegistryStatus
        failureCategory="integrity"
        interactive={false}
        onRetry={onRetry}
        status="failed"
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('公开目录内容校验未通过');
    expect(alert).toHaveTextContent('安装调整已暂停');
    const retry = screen.getByRole('button', { name: '重试公开目录' });
    expect(retry).toHaveAttribute('title', '重试公开目录');
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('describes each install state without inventing a solver verdict', () => {
    const selection = packageSelection({ actual: '1.0.0', proposed: '2.0.0' });
    expect(describePackageInstallState(selection)).toBe(
      '已安装 v1.0.0，将切换到 v2.0.0',
    );
    const unlocked = packageSelection({
      proposed: null,
      proposedMember: true,
      intent: { operation: 'add-unlocked', version: null },
    });
    expect(describePackageInstallState(unlocked)).toBe('将安装（自动选择版本）');
    const pendingCheck = packageSelection({
      proposed: null,
      proposedMember: true,
      intent: { operation: 'pin', version: '2.0.0' },
    });
    expect(describePackageInstallState(pendingCheck)).toBe('将安装，版本待确认');
    expect(describePackageInstallState(packageSelection())).toBe('未安装');
    expect(describePackageInstallState(packageSelection({ proposed: '2.0.0' })))
      .toBe('将安装 v2.0.0');
    expect(describePackageInstallState(packageSelection({
      actual: '1.0.0',
      proposed: '1.0.0',
    }))).toBe('已安装 v1.0.0');
    expect(describePackageInstallState(packageSelection({
      actual: '1.0.0',
      proposedMember: false,
      intent: { operation: 'remove', version: null },
    }))).toBe('已安装 v1.0.0，将卸载');
  });

  it('mirrors the status text on the directory primary when nothing is actionable', () => {
    expect(presentDirectoryPackageInstall(packageSelection({
      proposed: null,
      proposedMember: true,
      intent: { operation: 'add-unlocked', version: null },
    })).primary).toMatchObject({
      label: '将安装（自动选择版本）',
      intent: null,
      disabled: true,
    });
  });
});
