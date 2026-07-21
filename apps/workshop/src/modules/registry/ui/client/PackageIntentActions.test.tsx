/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConsumerDirectoryItemV1 } from '@/modules/registry/domain';

import {
  describeConsumerPackageSelection,
  DirectoryPackageIntentAction,
  ExactReleaseIntentActions,
  selectConsumerPackageSelection,
} from './PackageIntentActions';

const mockedPreview = vi.hoisted(() => ({
  setPackageIntent: vi.fn(),
  value: {} as Record<string, unknown>,
}));

vi.mock('@/modules/local-preview/ui/session', () => ({
  useWorkshopPreview: () => mockedPreview.value,
}));

const packageId = 'dlc:daoyuan.actions';
const item: ConsumerDirectoryItemV1 = {
  packageId,
  type: 'dlc',
  publisher: null,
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
        status="ready"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '+ 优先最新版' }));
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
        status="ready"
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
        status="ready"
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
        status="ready"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '+ 加入 v2.0.0' }));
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
        status="ready"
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
        status="ready"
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
        status="ready"
      />,
    );
    fireEvent.click(screen.getByRole('button', {
      name: '取消锁定 · 优先最新版',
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
        status="ready"
      />,
    );
    fireEvent.click(screen.getByRole('button', {
      name: '取消锁定 · 优先最新版',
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
        status="ready"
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
        status="ready"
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
        status="ready"
      />,
    );
    expect(screen.getByRole('button', { name: '切换到 v2.0.0' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '移出配置' })).toBeEnabled();
    expect(screen.getByText('当前角色卡版本不支持新增、切换或锁定内容'))
      .toBeInTheDocument();

    view.rerender(
      <ExactReleaseIntentActions
        packageId={packageId}
        version="1.0.0"
        availability="yanked"
        interactive
        status="ready"
      />,
    );
    expect(screen.getByRole('button', { name: '移出配置' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /加入|切换|锁定/u }))
      .not.toBeInTheDocument();
  });

  it('describes actual and proposed sides without inventing a solver verdict', () => {
    const selection = selectConsumerPackageSelection(
      state({ actual: '1.0.0', proposed: '2.0.0' }) as never,
      packageId,
    );
    expect(describeConsumerPackageSelection(selection)).toBe(
      '当前 v1.0.0 · 调整后 v2.0.0',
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
      '当前未安装 · 调整后版本待检查',
    );
  });
});
