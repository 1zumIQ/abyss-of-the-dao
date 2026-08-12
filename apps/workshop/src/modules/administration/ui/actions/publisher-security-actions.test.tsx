/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopPublisherDetailReadModelV1 } from '@/modules/identity/domain';

import { PublisherSecurityActions } from './publisher-security-actions';

const shell = vi.hoisted(() => ({
  readModelChanged: vi.fn(),
  sendWorkshopMutation: vi.fn(),
}));

vi.mock('@/modules/shell/ui', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/shell/ui')>(),
  sendWorkshopMutation: shell.sendWorkshopMutation,
}));

const publisherId = `pub_v1_${'a'.repeat(32)}`;

const publisher: Pick<
  WorkshopPublisherDetailReadModelV1,
  | 'displayName'
  | 'publisherId'
  | 'roles'
  | 'securityRevision'
  | 'status'
  | 'username'
  | 'viewerIsTarget'
> = {
  displayName: 'Snow',
  publisherId,
  roles: ['moderator', 'admin'],
  securityRevision: 4,
  status: 'active',
  username: 'snow',
  viewerIsTarget: true,
};

beforeEach(() => {
  shell.sendWorkshopMutation.mockReset();
  shell.readModelChanged.mockReset();
  shell.sendWorkshopMutation.mockResolvedValue({
    schemaVersion: 1,
    data: {
      mutationId: '0198a111-2222-7333-8444-555555555551',
      publisherId,
      roles: ['moderator', 'admin'],
      securityRevision: 5,
      status: 'banned',
      occurredAt: '2026-07-27T00:00:00.000Z',
    },
  });
});

function prepare(operation = 'status:ban') {
  render(<PublisherSecurityActions publisher={publisher} />);
  fireEvent.change(screen.getByRole('combobox', { name: '要执行的操作' }), {
    target: { value: operation },
  });
  fireEvent.change(screen.getByRole('textbox', { name: '原因' }), {
    target: { value: 'Security review requires this change' },
  });
  const trigger = screen.getByRole('button', { name: '继续确认' });
  trigger.focus();
  fireEvent.click(trigger);
  return trigger;
}

describe('PublisherSecurityActions high-risk policy', () => {
  it('does not mutate before confirmation and restores focus after abort', async () => {
    const trigger = prepare();
    const dialog = screen.getByRole('dialog', { name: '封禁发布者？' });

    expect(dialog).toHaveAccessibleDescription(
      new RegExp(`目标：Snow（@snow，${publisherId}）`, 'u'),
    );
    expect(dialog).toHaveAccessibleDescription(
      /后果：该账号将不能继续执行 Workshop 写操作/u,
    );
    expect(dialog).toHaveAccessibleDescription(
      /不可撤销：本次安全操作记录会永久保留/u,
    );
    expect(dialog).toHaveAccessibleDescription(
      /自操作警告：这是你当前登录的账号/u,
    );
    expect(shell.sendWorkshopMutation).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: '取消' }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(shell.sendWorkshopMutation).not.toHaveBeenCalled();
  });

  it('submits the prepared action only from the explicit confirmation button', async () => {
    prepare();
    fireEvent.click(screen.getByRole('button', { name: '确认封禁' }));

    await waitFor(() => expect(shell.sendWorkshopMutation).toHaveBeenCalledTimes(1));
    expect(shell.sendWorkshopMutation).toHaveBeenCalledWith(expect.objectContaining({
      operationLabel: '发布者状态或权限调整',
      pathname: `/workshop/api/admin/publishers/${publisherId}/status`,
      body: expect.objectContaining({
        schemaVersion: 1,
        data: expect.objectContaining({
          publisherId,
          reason: 'Security review requires this change',
          status: 'banned',
        }),
      }),
    }));
  });

  it('adds a specific self-lockout warning before revoking the viewer admin role', () => {
    prepare('role:revoke:admin');

    expect(screen.getByRole('dialog', { name: '撤销管理员角色？' }))
      .toHaveAccessibleDescription(
        /自操作警告：这是你当前登录的账号；确认后当前账号可能立即失去管理区访问权/u,
      );
    expect(shell.sendWorkshopMutation).not.toHaveBeenCalled();
  });

  it('keeps a committed result when the projection refresh fails', async () => {
    shell.readModelChanged.mockRejectedValueOnce(new Error('refresh unavailable'));
    render(
      <PublisherSecurityActions
        onReadModelChanged={shell.readModelChanged}
        publisher={publisher}
      />,
    );
    fireEvent.change(screen.getByRole('textbox', { name: '原因' }), {
      target: { value: 'Security review requires this change' },
    });
    fireEvent.click(screen.getByRole('button', { name: '继续确认' }));
    fireEvent.click(screen.getByRole('button', { name: '确认封禁' }));

    expect(await screen.findByText(
      '操作已记录，但最新账号状态读取失败。请重新读取后确认。',
    )).toBeInTheDocument();
    expect(shell.sendWorkshopMutation).toHaveBeenCalledOnce();
  });

  it('discards a prepared action when the read model becomes stale', () => {
    const view = render(<PublisherSecurityActions publisher={publisher} />);
    fireEvent.change(screen.getByRole('textbox', { name: '原因' }), {
      target: { value: 'Security review requires this change' },
    });
    fireEvent.click(screen.getByRole('button', { name: '继续确认' }));
    expect(screen.getByRole('dialog', { name: '封禁发布者？' }))
      .toBeInTheDocument();

    view.rerender(
      <PublisherSecurityActions disabled publisher={publisher} />,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '继续确认' })).toBeDisabled();

    view.rerender(<PublisherSecurityActions publisher={publisher} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: '原因' })).toHaveValue('');
    expect(shell.sendWorkshopMutation).not.toHaveBeenCalled();
  });
});
