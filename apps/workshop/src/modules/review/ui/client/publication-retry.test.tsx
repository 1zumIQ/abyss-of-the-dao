/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  WorkshopMutationError,
} from '@/modules/shell/ui/client-http';

import { PublicationRetry } from './publication-retry';

const ids = [
  '019b1022-8a8e-7a86-96e8-3d458ac39603',
  '019b1022-8a8e-7a86-96e8-3d458ac39604',
] as const;

const mocks = vi.hoisted(() => {
  return {
    mutate: vi.fn(),
    sendMutation: vi.fn(),
    uuidV7: vi.fn(),
  };
});

vi.mock('uuid', () => ({ v7: mocks.uuidV7 }));
vi.mock('swr', () => ({
  useSWRConfig: () => ({ mutate: mocks.mutate }),
}));
vi.mock('@/modules/shell/ui/client-http', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/shell/ui/client-http')>(),
  sendWorkshopMutation: mocks.sendMutation,
}));

const releasePublicationId = '01890d57-02d8-7cc1-98a1-123456789a03';
const targetLabel =
  `mod:pub.snow@1.2.3（发布 ${releasePublicationId}）`;

beforeEach(() => {
  mocks.mutate.mockReset();
  mocks.sendMutation.mockReset();
  mocks.uuidV7.mockReset();
  ids.forEach((id) => mocks.uuidV7.mockReturnValueOnce(id));
});

describe('PublicationRetry command outcome', () => {
  function renderRetry(onProjectionRefresh?: () => Promise<void>) {
    return render(
      <PublicationRetry
        releasePublicationId={releasePublicationId}
        onProjectionRefresh={onProjectionRefresh}
        targetLabel={targetLabel}
      />,
    );
  }

  it('refreshes the exact containing operations page after registration', async () => {
    const onProjectionRefresh = vi.fn(async () => undefined);
    mocks.sendMutation.mockResolvedValueOnce({ schemaVersion: 1, data: {} });
    mocks.mutate.mockResolvedValue(undefined);
    renderRetry(onProjectionRefresh);

    confirmRetry();

    await waitFor(() => expect(onProjectionRefresh).toHaveBeenCalledOnce());
    expect(mocks.mutate).toHaveBeenCalledTimes(4);
    expect(mocks.sendMutation.mock.calls[0]?.[0].body).not.toHaveProperty(
      'data.releasePublicationId',
    );
  });

  it('allows another retry when a refreshed projection exposes a new attempt', async () => {
    mocks.sendMutation.mockResolvedValueOnce({ schemaVersion: 1, data: {} });
    mocks.mutate.mockResolvedValue(undefined);
    const view = render(
      <PublicationRetry
        key={ids[0]}
        releasePublicationId={releasePublicationId}
        targetLabel={targetLabel}
      />,
    );

    confirmRetry();
    expect(await screen.findByRole('button', {
      name: '发布重试已登记',
    })).toBeDisabled();

    view.rerender(
      <PublicationRetry
        key={ids[1]}
        releasePublicationId={releasePublicationId}
        targetLabel={targetLabel}
      />,
    );
    expect(screen.getByRole('button', { name: '重试发布' })).toBeEnabled();
  });

  function confirmRetry() {
    fireEvent.click(screen.getByRole('button', { name: '重试发布' }));
    fireEvent.click(screen.getByRole('button', { name: '确认重试发布' }));
  }

  it('never presents or resubmits a committed retry when refresh fails', async () => {
    mocks.sendMutation.mockResolvedValueOnce({ schemaVersion: 1, data: {} });
    mocks.mutate
      .mockRejectedValueOnce(new Error('GET unavailable'))
      .mockResolvedValueOnce(undefined);
    renderRetry();

    confirmRetry();

    expect(await screen.findByText(
      /重试已登记.*页面未能读取最新状态/u,
    )).toBeInTheDocument();
    const committedButton = screen.getByRole('button', {
      name: '发布重试已登记',
    });
    expect(committedButton).toBeDisabled();
    fireEvent.click(committedButton);
    expect(mocks.sendMutation).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', {
      name: '重新读取发布状态',
    }));
    await waitFor(() => {
      expect(screen.getByText('发布重试已登记，最新状态已重新读取。'))
        .toBeInTheDocument();
    });

    expect(mocks.sendMutation).toHaveBeenCalledTimes(1);
    expect(mocks.mutate).toHaveBeenCalledTimes(8);
    expect(mocks.uuidV7).toHaveBeenCalledTimes(1);
  });

  it('reuses the request ID only while the command outcome is unknown', async () => {
    mocks.sendMutation
      .mockRejectedValueOnce(new WorkshopMutationError(
        '结果尚未确认',
        null,
        null,
        true,
      ))
      .mockResolvedValueOnce({ schemaVersion: 1, data: {} });
    mocks.mutate.mockResolvedValueOnce(undefined);
    renderRetry();

    confirmRetry();
    await screen.findByText('结果尚未确认');
    confirmRetry();
    await screen.findByText(/从当前进度继续执行/u);

    expect(mocks.sendMutation).toHaveBeenCalledTimes(2);
    expect(mocks.sendMutation.mock.calls[1]?.[0].body)
      .toEqual(mocks.sendMutation.mock.calls[0]?.[0].body);
    expect(mocks.uuidV7).toHaveBeenCalledTimes(1);
  });

  it('rotates the request ID after a definitive failed command', async () => {
    mocks.sendMutation
      .mockRejectedValueOnce(new WorkshopMutationError(
        '当前状态不允许重试',
        409,
        'PUBLICATION_STATE_CONFLICT',
      ))
      .mockResolvedValueOnce({ schemaVersion: 1, data: {} });
    mocks.mutate.mockResolvedValueOnce(undefined);
    renderRetry();

    confirmRetry();
    await screen.findByText('当前状态不允许重试');
    confirmRetry();
    await screen.findByText(/从当前进度继续执行/u);

    expect(mocks.sendMutation.mock.calls[0]?.[0].body.data.clientRequestId)
      .toBe(ids[0]);
    expect(mocks.sendMutation.mock.calls[1]?.[0].body.data.clientRequestId)
      .toBe(ids[1]);
    expect(mocks.uuidV7).toHaveBeenCalledTimes(2);
  });

  it('aborts without registering an attempt and restores focus to the retry trigger', async () => {
    renderRetry();
    const trigger = screen.getByRole('button', { name: '重试发布' });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: '登记新的发布重试？' });
    expect(dialog).toHaveAccessibleDescription(
      new RegExp(`目标：${targetLabel}`, 'u'),
    );
    expect(dialog).toHaveAccessibleDescription(
      /不可撤销：重试登记后不能撤销或删除这次尝试/u,
    );
    expect(mocks.sendMutation).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '取消' }));

    await waitFor(() => expect(trigger).toHaveFocus());
    expect(mocks.sendMutation).not.toHaveBeenCalled();
  });

  it('closes a prepared retry when its projection becomes stale', async () => {
    const view = renderRetry();
    fireEvent.click(screen.getByRole('button', { name: '重试发布' }));
    expect(screen.getByRole('dialog', { name: '登记新的发布重试？' }))
      .toBeInTheDocument();

    view.rerender(
      <PublicationRetry
        disabled
        releasePublicationId={releasePublicationId}
        targetLabel={targetLabel}
      />,
    );

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '登记新的发布重试？' }))
        .not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: '重试发布' })).toBeDisabled();
    view.rerender(
      <PublicationRetry
        releasePublicationId={releasePublicationId}
        targetLabel={targetLabel}
      />,
    );
    expect(screen.queryByRole('dialog', { name: '登记新的发布重试？' }))
      .not.toBeInTheDocument();
    expect(mocks.sendMutation).not.toHaveBeenCalled();
  });
});
