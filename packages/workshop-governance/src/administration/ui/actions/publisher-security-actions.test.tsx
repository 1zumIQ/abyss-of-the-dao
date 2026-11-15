/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopPublisherDetailReadModelV1 } from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';

import { PublisherAccountMenu } from './publisher-security-actions';

const shell = vi.hoisted(() => ({
  readModelChanged: vi.fn(),
  sendWorkshopMutation: vi.fn(),
}));

vi.mock('@daoyuan/workshop-client/shell/client-http', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-client/shell/client-http')>(),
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

const reason = 'Security review requires this change';

const menuItems = {
  status: 'Ban publisher…',
  moderator: 'Revoke reviewer role…',
  admin: 'Revoke administrator role…',
} as const;

async function choose(operation: keyof typeof menuItems = 'status') {
  const trigger = screen.getByRole('button', { name: 'Manage account' });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  await flushPendingUpdates();
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: menuItems[operation] }));
  await flushPendingUpdates();
  return trigger;
}

async function prepare(operation: keyof typeof menuItems = 'status') {
  render(<PublisherAccountMenu publisher={publisher} />);
  return choose(operation);
}

function fillReason(value = reason) {
  fireEvent.change(screen.getByRole('textbox', { name: "Reason" }), { target: { value } });
}

describe('PublisherAccountMenu', () => {
  it('names the account and what the action does before anything is sent', async () => {
    const trigger = await prepare();
    const dialog = screen.getByRole('dialog', { name: "Ban Snow?" });

    expect(within(dialog).getByText('Snow')).toBeVisible();
    expect(within(dialog).getByText(/@snow/u)).toBeVisible();
    expect(within(dialog).getByTitle(publisherId)).toBeVisible();
    const effects = within(dialog).getByRole('list', { name: 'What this does' });
    expect(effects).toHaveTextContent(/no longer be able to make changes in Workshop/u);
    expect(effects).toHaveTextContent(/ban is recorded permanently/u);
    expect(effects).toHaveTextContent(/banning your own account/u);
    expect(within(dialog).getByRole('button', { name: "Confirm ban Snow" })).toBeDisabled();
    expect(shell.sendWorkshopMutation).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: "Cancel" }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(shell.sendWorkshopMutation).not.toHaveBeenCalled();
  });

  it('submits the chosen action with its reason from the confirmation button', async () => {
    await prepare();
    fillReason();
    fireEvent.click(screen.getByRole('button', { name: "Confirm ban Snow" }));

    await waitFor(() => expect(shell.sendWorkshopMutation).toHaveBeenCalledTimes(1));
    expect(shell.sendWorkshopMutation).toHaveBeenCalledWith(expect.objectContaining({
      pathname: `/workshop/api/admin/publishers/${publisherId}/status`,
      body: expect.objectContaining({
        schemaVersion: 1,
        data: expect.objectContaining({
          publisherId,
          reason,
          status: 'banned',
        }),
      }),
    }));
  });

  it('adds a specific self-lockout warning before revoking the viewer admin role', async () => {
    await prepare('admin');

    expect(within(screen.getByRole('dialog', { name: "Revoke Snow’s administrator role?" }))
      .getByRole('list', { name: 'What this does' }))
      .toHaveTextContent(/removing your own administration access/u);
    expect(shell.sendWorkshopMutation).not.toHaveBeenCalled();
  });

  it('reuses its mutation ID only while the exact outcome is unknown', async () => {
    shell.sendWorkshopMutation
      .mockRejectedValueOnce(new WorkshopMutationError(
        'The network connection failed and the outcome is unconfirmed.',
        null,
        null,
        true,
      ))
      .mockRejectedValueOnce(new WorkshopMutationError(
        'The administration request was rejected.',
        403,
        null,
        false,
      ));
    await prepare();
    fillReason();
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const confirm = screen.getByRole('button', { name: "Confirm ban Snow" });
      await waitFor(() => expect(confirm).toBeEnabled());
      fireEvent.click(confirm);
      await waitFor(() => expect(shell.sendWorkshopMutation).toHaveBeenCalledTimes(attempt));
    }

    const mutationIds = shell.sendWorkshopMutation.mock.calls
      .map(([request]) => request.body.data.mutationId);
    expect(mutationIds[1]).toBe(mutationIds[0]);
    expect(mutationIds[2]).not.toBe(mutationIds[1]);
  });

  it('keeps a committed result when the projection refresh fails', async () => {
    shell.readModelChanged.mockRejectedValueOnce(new Error('refresh unavailable'));
    render(
      <PublisherAccountMenu
        onReadModelChanged={shell.readModelChanged}
        publisher={publisher}
      />,
    );
    await choose();
    fillReason();
    fireEvent.click(screen.getByRole('button', { name: "Confirm ban Snow" }));

    expect(await screen.findByText(
      "Changes saved. Refresh to check the latest account status.",
    )).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(shell.sendWorkshopMutation).toHaveBeenCalledOnce();
  });

  it('closes an open action when the read model becomes stale', async () => {
    const view = render(<PublisherAccountMenu publisher={publisher} />);
    await choose();
    fillReason();
    expect(screen.getByRole('dialog', { name: "Ban Snow?" })).toBeInTheDocument();

    view.rerender(<PublisherAccountMenu disabled publisher={publisher} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Manage account' })).toBeDisabled();

    view.rerender(<PublisherAccountMenu publisher={publisher} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await choose();
    expect(screen.getByRole('textbox', { name: "Reason" })).toHaveValue('');
    expect(shell.sendWorkshopMutation).not.toHaveBeenCalled();
  });
});
