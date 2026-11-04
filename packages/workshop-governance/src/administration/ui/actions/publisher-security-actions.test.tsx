/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopPublisherDetailReadModelV1 } from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';

import { PublisherSecurityActions } from './publisher-security-actions';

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

function prepare(operation = 'status:ban') {
  render(<PublisherSecurityActions publisher={publisher} />);
  fireEvent.change(screen.getByRole('combobox', { name: "Action to perform" }), {
    target: { value: operation },
  });
  fireEvent.change(screen.getByRole('textbox', { name: "Reason" }), {
    target: { value: 'Security review requires this change' },
  });
  const trigger = screen.getByRole('button', { name: "Continue to confirmation" });
  trigger.focus();
  fireEvent.click(trigger);
  return trigger;
}

describe('PublisherSecurityActions high-risk policy', () => {
  it('does not mutate before confirmation and restores focus after abort', async () => {
    const trigger = prepare();
    const dialog = screen.getByRole('dialog', { name: "Ban publisher?" });

    expect(dialog).toHaveAccessibleDescription(
      new RegExp(`Target: Snow（@snow，${publisherId}）`, 'u'),
    );
    expect(dialog).toHaveAccessibleDescription(
      /no longer be able to make changes in Workshop/u,
    );
    expect(dialog).toHaveAccessibleDescription(
      /ban is recorded permanently/u,
    );
    expect(dialog).toHaveAccessibleDescription(
      /banning your own account/u,
    );
    expect(shell.sendWorkshopMutation).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: "Cancel" }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(shell.sendWorkshopMutation).not.toHaveBeenCalled();
  });

  it('submits the prepared action only from the explicit confirmation button', async () => {
    prepare();
    fireEvent.click(screen.getByRole('button', { name: "Confirm ban" }));

    await waitFor(() => expect(shell.sendWorkshopMutation).toHaveBeenCalledTimes(1));
    expect(shell.sendWorkshopMutation).toHaveBeenCalledWith(expect.objectContaining({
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

    expect(screen.getByRole('dialog', { name: "Revoke administrator role?" }))
      .toHaveAccessibleDescription(
        /removing your own administration access/u,
      );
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
    prepare();
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      if (attempt > 1) {
        // The confirmation dialog closes after the failure settles.
        const trigger = await screen.findByRole('button', { name: "Continue to confirmation" });
        await waitFor(() => expect(trigger).toBeEnabled());
        fireEvent.click(trigger);
      }
      fireEvent.click(await screen.findByRole('button', { name: "Confirm ban" }));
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
      <PublisherSecurityActions
        onReadModelChanged={shell.readModelChanged}
        publisher={publisher}
      />,
    );
    fireEvent.change(screen.getByRole('textbox', { name: "Reason" }), {
      target: { value: 'Security review requires this change' },
    });
    fireEvent.click(screen.getByRole('button', { name: "Continue to confirmation" }));
    fireEvent.click(screen.getByRole('button', { name: "Confirm ban" }));

    expect(await screen.findByText(
      "Changes saved. Refresh to check the latest account status.",
    )).toBeInTheDocument();
    expect(shell.sendWorkshopMutation).toHaveBeenCalledOnce();
  });

  it('discards a prepared action when the read model becomes stale', () => {
    const view = render(<PublisherSecurityActions publisher={publisher} />);
    fireEvent.change(screen.getByRole('textbox', { name: "Reason" }), {
      target: { value: 'Security review requires this change' },
    });
    fireEvent.click(screen.getByRole('button', { name: "Continue to confirmation" }));
    expect(screen.getByRole('dialog', { name: "Ban publisher?" }))
      .toBeInTheDocument();

    view.rerender(
      <PublisherSecurityActions disabled publisher={publisher} />,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Continue to confirmation" })).toBeDisabled();

    view.rerender(<PublisherSecurityActions publisher={publisher} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: "Reason" })).toHaveValue('');
    expect(shell.sendWorkshopMutation).not.toHaveBeenCalled();
  });
});
