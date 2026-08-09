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
  describeConsumerPackageSelection,
  DirectoryPackageIntentAction,
  ExactReleaseIntentActions,
  PackageIntentRegistryStatus,
  selectConsumerPackageSelection,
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
  useWorkshopPreviewPackageSelection: (selectedPackageId: string) => {
    const previewState = (mockedPreview.value as {
      state: ReturnType<typeof state> & {
        card?: Readonly<{ status: string }>;
      };
    }).state;
    const node = previewState.projection.graph.nodes.find((candidate) => (
      candidate.ownerId === selectedPackageId
    ));
    const intent = previewState.packageIntents.find((candidate) => (
      candidate.packageId === selectedPackageId
    )) ?? null;
    return {
      actualVersion: node?.versions.actual ?? null,
      proposedVersion: node?.versions.proposed ?? null,
      actual: node?.membership.actual ?? false,
      proposed: node?.membership.proposed ?? false,
      hardPinned: node?.hardPinned ?? false,
      intent,
      unsupportedCard: previewState.card?.status === 'unsupported-card',
    };
  },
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

function state(overrides: Readonly<{
  actual?: string | null;
  actualMember?: boolean;
  proposed?: string | null;
  proposedMember?: boolean;
  hardPinned?: boolean;
  intent?: Readonly<{
    operation: 'add-unlocked' | 'pin' | 'remove';
    version: string | null;
  }>;
}> = {}) {
  const actual = overrides.actual ?? null;
  const proposed = overrides.proposed ?? null;
  const actualMember = overrides.actualMember ?? (actual !== null);
  const proposedMember = overrides.proposedMember ?? (proposed !== null);
  const hasNode = actualMember || proposedMember || overrides.intent !== undefined;
  return {
    readOnly: false,
    packageIntents: overrides.intent ? [{ packageId, ...overrides.intent }] : [],
    projection: {
      graph: {
        nodes: hasNode ? [{
          kind: 'package',
          ownerId: packageId,
          membership: { actual: actualMember, proposed: proposedMember },
          versions: { actual, proposed },
          hardPinned: overrides.hardPinned ?? false,
        }] : [],
      },
    },
  };
}

describe('consumer package intent actions', () => {
  beforeEach(() => {
    mockedPreview.setPackageIntent.mockReset();
    mockedPreview.setPackageIntent.mockResolvedValue(true);
    mockedPreview.value = {
      actions: { setPackageIntent: mockedPreview.setPackageIntent },
      state: state(),
    };
  });

  it('keeps directory + unlocked and exact pin paths separate', async () => {
    const view = render(
      <DirectoryPackageIntentAction
        item={item}
        interactive
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '加入预览' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'add-unlocked' },
    ));
    fireEvent.change(screen.getByLabelText('锁定 Actions Fixture 的版本'), {
      target: { value: '2.0.0' },
    });
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'pin', version: '2.0.0' },
    ));
    expect(screen.getAllByRole('option')).toHaveLength(4);

    mockedPreview.value = {
      ...mockedPreview.value,
      state: state({ actual: '3.0.0', proposed: '3.0.0' }),
    };
    view.rerender(
      <DirectoryPackageIntentAction
        item={item}
        interactive
      />,
    );
    expect(screen.getByRole('button', { name: '已安装 v3.0.0' })).toBeDisabled();

    mockedPreview.value = {
      ...mockedPreview.value,
      state: state({
        actual: '3.0.0',
        proposedMember: false,
        intent: { operation: 'remove', version: null },
      }),
    };
    view.rerender(
      <DirectoryPackageIntentAction
        item={item}
        interactive
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '撤销移除' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenLastCalledWith(
      packageId,
      { operation: 'clear' },
    ));
  });

  it('offers exact add, switch, lock and unlock without a version menu', async () => {
    const view = render(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="2.0.0"
        availability="available"
        interactive
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '加入 v2.0.0' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'pin', version: '2.0.0' },
    ));
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();

    mockedPreview.value = {
      ...mockedPreview.value,
      state: state({ actual: '1.0.0', proposed: '1.0.0' }),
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
      state: state({ actual: '2.0.0', proposed: '2.0.0' }),
    };
    view.rerender(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="2.0.0"
        availability="available"
        interactive
      />,
    );
    expect(screen.getByRole('button', { name: '锁定此版本' }))
      .toBeInTheDocument();

    mockedPreview.value = {
      ...mockedPreview.value,
      state: state({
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
    fireEvent.click(screen.getByRole('button', {
      name: '改为自动选择版本',
    }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'add-unlocked' },
    ));

    mockedPreview.value = {
      ...mockedPreview.value,
      state: state({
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
    fireEvent.click(screen.getByRole('button', {
      name: '改为自动选择版本',
    }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenLastCalledWith(
      packageId,
      { operation: 'clear' },
    ));
  });

  it('keeps yanked releases readonly except for removing an actual install', async () => {
    mockedPreview.value = {
      ...mockedPreview.value,
      state: state({ actual: '1.0.0', proposed: '1.0.0' }),
    };
    render(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="1.0.0"
        availability="yanked"
        interactive
      />,
    );

    expect(screen.getByRole('button', { name: '移出配置' })).toBeInTheDocument();
    expect(screen.queryByText(/加入|切换|锁定/u)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '移出配置' }));
    await waitFor(() => expect(mockedPreview.setPackageIntent).toHaveBeenCalledWith(
      packageId,
      { operation: 'remove' },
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
      state: {
        ...state({ actual: '1.0.0', proposed: '1.0.0' }),
        card: { status: 'unsupported-card' },
      },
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
    expect(screen.getByRole('button', { name: '移出配置' })).toBeEnabled();
    expect(screen.getByText('当前角色卡版本暂不支持调整扩展'))
      .toBeInTheDocument();

    view.rerender(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="1.0.0"
        availability="yanked"
        interactive
      />,
    );
    expect(screen.getByRole('button', { name: '移出配置' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /加入|切换|锁定/u }))
      .not.toBeInTheDocument();
  });

  it('keeps controls busy with an explicit pending announcement', async () => {
    let resolveIntent!: (succeeded: boolean) => void;
    mockedPreview.setPackageIntent.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        resolveIntent = resolve;
      }),
    );
    render(
      <DirectoryPackageIntentAction
        item={item}
        interactive
      />,
    );

    const add = screen.getByRole('button', { name: '加入预览' });
    fireEvent.click(add);

    expect(screen.getByText('正在调整本地方案…')).toBeInTheDocument();
    expect(screen.getByRole('group', {
      name: 'Actions Fixture 本地方案',
    })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).not.toHaveAttribute('aria-busy');
    expect(add).toBeDisabled();
    expect(screen.getByLabelText('锁定 Actions Fixture 的版本'))
      .toBeDisabled();

    await act(async () => resolveIntent(true));
    expect(screen.queryByText('正在调整本地方案…')).not.toBeInTheDocument();
  });

  it('treats a false command result as a local failure and retries its intent', async () => {
    mockedPreview.setPackageIntent
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    render(
      <DirectoryPackageIntentAction
        item={item}
        interactive
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '加入预览' }));
    const retry = await screen.findByRole('button', { name: '重试调整' });
    expect(screen.getByText('未能更新本地方案。')).toBeInTheDocument();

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
      expect(screen.queryByRole('button', { name: '重试调整' }))
        .not.toBeInTheDocument();
    });
  });

  it('retains a failed pin selection and clears it only after success', async () => {
    mockedPreview.setPackageIntent
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    render(
      <DirectoryPackageIntentAction
        item={item}
        interactive
      />,
    );

    const select = screen.getByLabelText('锁定 Actions Fixture 的版本');
    fireEvent.change(select, { target: { value: '2.0.0' } });
    await screen.findByRole('button', { name: '重试调整' });
    expect(select).toHaveValue('2.0.0');

    fireEvent.click(screen.getByRole('button', { name: '重试调整' }));
    await waitFor(() => expect(select).toHaveValue(''));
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
    render(
      <DirectoryPackageIntentAction
        item={item}
        interactive
      />,
    );

    const select = screen.getByLabelText('锁定 Actions Fixture 的版本');
    fireEvent.change(select, { target: { value: '2.0.0' } });
    await screen.findByRole('button', { name: '重试调整' });
    expect(select).toHaveValue('2.0.0');

    fireEvent.click(screen.getByRole('button', { name: '加入预览' }));
    await waitFor(() => expect(select).toHaveValue(''));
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
    expect(status).toHaveTextContent('请刷新页面后再调整本地方案。');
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
      '启用 JavaScript 后可检查并调整本地方案。',
    );
    expect(status).not.toHaveTextContent('正在');
    expect(status).not.toHaveTextContent('稍后');
  });

  it('keeps a classified integrity failure while pausing local changes', () => {
    render(
      <PackageIntentRegistryStatus
        failureCategory="integrity"
        interactive={false}
        onRetry={vi.fn()}
        status="failed"
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('公开目录内容校验未通过');
    expect(alert).toHaveTextContent('本地方案调整已暂停');
  });

  it('describes actual and proposed sides without inventing a solver verdict', () => {
    const selection = selectConsumerPackageSelection(
      state({ actual: '1.0.0', proposed: '2.0.0' }) as never,
      packageId,
    );
    expect(describeConsumerPackageSelection(selection)).toBe(
      '当前 v1.0.0，调整后 v2.0.0',
    );
    const unresolved = selectConsumerPackageSelection(
      state({
        proposed: null,
        proposedMember: true,
        intent: { operation: 'add-unlocked', version: null },
      }) as never,
      packageId,
    );
    expect(describeConsumerPackageSelection(unresolved)).toBe(
      '当前未安装，调整后版本待检查',
    );
  });
});
