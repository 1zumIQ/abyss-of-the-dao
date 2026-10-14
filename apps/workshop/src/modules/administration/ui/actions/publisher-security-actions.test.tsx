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
      /Consequence: This account will no longer be able to perform Workshop writes/u,
    );
    expect(dialog).toHaveAccessibleDescription(
      /Irreversible: This security action is recorded permanently/u,
    );
    expect(dialog).toHaveAccessibleDescription(
      /Self-action warning: This is your signed-in account/u,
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
      operationLabel: "Publisher state or permission change",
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
        /Self-action warning: This is your signed-in account\. Confirming may immediately remove administration access/u,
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
    fireEvent.change(screen.getByRole('textbox', { name: "Reason" }), {
      target: { value: 'Security review requires this change' },
    });
    fireEvent.click(screen.getByRole('button', { name: "Continue to confirmation" }));
    fireEvent.click(screen.getByRole('button', { name: "Confirm ban" }));

    expect(await screen.findByText(
      "Action recorded, but the latest account state could not be loaded. Reload to confirm.",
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
