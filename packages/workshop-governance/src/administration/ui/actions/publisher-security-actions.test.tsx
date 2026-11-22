/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopPublisherDetailReadModelV1 } from '@daoyuan/workshop-governance/identity/domain';

import { messages } from '../publisher-messages';
import { messages as sharedMessages } from '../shared-messages';
import { PublisherAccountMenu } from './publisher-security-actions';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tShared = (key: keyof typeof sharedMessages.en, parameters?: MessageParameters) =>
  translate(sharedMessages, 'en', key, parameters);
const MANAGE_ACCOUNT = t('publisheraccountmenu.manageAccount');
const REASON = t('publishersecurityactionsform.reason');
const EFFECTS = tShared('moderationreasondialog.effects');
const BAN_DIALOG = t('operationpolicy.banPublisher', { name: 'Snow' });
/** The confirm button names its target: "Confirm ban Snow". */
const CONFIRM_BAN = `${t('operationpolicy.confirmBan')} Snow`;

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

type SentCommand = Readonly<{
  pathname: string;
  method: string | undefined;
  body: { schemaVersion: number; data: Record<string, unknown> & { mutationId: string } };
}>;

/** A network failure, whose outcome nobody knows. */
const networkFailure = () => Promise.reject(new TypeError('Failed to fetch'));
/** A refusal the server answered, so the action surely did not happen. */
const refused = () => Response.json(
  { schemaVersion: 1, data: { code: 'FORBIDDEN', message: 'The administration request was rejected.' } },
  { status: 403 },
);
/** The server records the command it was sent. */
const recorded = (command: SentCommand) => Response.json({
  schemaVersion: 1,
  data: {
    mutationId: command.body.data.mutationId,
    publisherId,
    roles: ['moderator', 'admin'],
    securityRevision: 5,
    status: 'banned',
    occurredAt: '2026-07-27T00:00:00.000Z',
  },
});

/** Answers each command from `responses` in turn, repeating the last; records what was sent. */
function stubServer(
  responses: readonly ((command: SentCommand) => Response | Promise<Response>)[] = [recorded],
) {
  const sent: SentCommand[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const command: SentCommand = {
      pathname: new URL(String(input), window.location.origin).pathname,
      method: init?.method,
      body: JSON.parse(String(init?.body)) as SentCommand['body'],
    };
    const respond = responses[Math.min(sent.length, responses.length - 1)]!;
    sent.push(command);
    return respond(command);
  }));
  return sent;
}

afterEach(() => vi.unstubAllGlobals());

const reason = 'Security review requires this change';

const menuItems = {
  status: 'publishersecurityactionsform.banPublisher',
  moderator: 'publishersecurityactionsform.revokeReviewerRole',
  admin: 'publishersecurityactionsform.revokeAdministratorRole',
} as const;

async function choose(operation: keyof typeof menuItems = 'status') {
  const trigger = screen.getByRole('button', { name: MANAGE_ACCOUNT });
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  await flushPendingUpdates();
  fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', {
    name: t('publisheraccountmenu.item', { action: t(menuItems[operation]) }),
  }));
  await flushPendingUpdates();
  return trigger;
}

async function prepare(operation: keyof typeof menuItems = 'status') {
  render(<PublisherAccountMenu publisher={publisher} />);
  return choose(operation);
}

function fillReason(value = reason) {
  fireEvent.change(screen.getByRole('textbox', { name: REASON }), { target: { value } });
}

describe('PublisherAccountMenu', () => {
  it('names the account before anything is sent', async () => {
    const sent = stubServer();
    await prepare();

    const dialog = screen.getByRole('dialog', { name: BAN_DIALOG });
    expect(within(dialog).getByText('Snow')).toBeVisible();
    expect(within(dialog).getByText(/@snow/u)).toBeVisible();
    expect(within(dialog).getByTitle(publisherId)).toBeVisible();
    expect(within(dialog).getByRole('button', { name: CONFIRM_BAN })).toBeDisabled();
    expect(sent).toHaveLength(0);
  });

  it('says what banning does, warning about the viewer\'s own account', async () => {
    stubServer();
    await prepare();

    const effects = within(screen.getByRole('dialog', { name: BAN_DIALOG })).getByRole('list', { name: EFFECTS });
    expect(within(effects).getAllByRole('listitem').map((effect) => effect.textContent)).toEqual([
      t('operationpolicy.thisAccountWillNoLongerBeAbleToPerform'),
      t('operationpolicy.thisSecurityActionIsRecordedPermanentlyRestoringTheAccount'),
      t('operationpolicy.thisIsYourSignedInAccountConfirmingImmediatelyRemoves'),
    ]);
  });

  it('returns focus to Manage account when the action is cancelled', async () => {
    const sent = stubServer();
    const trigger = await prepare();

    fireEvent.click(within(screen.getByRole('dialog', { name: BAN_DIALOG }))
      .getByRole('button', { name: tShared('moderationreasondialog.cancel') }));

    await waitFor(() => expect(trigger).toHaveFocus());
    expect(sent).toHaveLength(0);
  });

  it('submits the chosen action with its reason from the confirmation button', async () => {
    const sent = stubServer();
    await prepare();
    fillReason();

    fireEvent.click(screen.getByRole('button', { name: CONFIRM_BAN }));

    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      pathname: `/workshop/api/admin/publishers/${publisherId}/status`,
      method: 'PUT',
      body: { schemaVersion: 1, data: { publisherId, reason, status: 'banned' } },
    });
  });

  it('adds a specific self-lockout warning before revoking the viewer admin role', async () => {
    const sent = stubServer();
    await prepare('admin');

    expect(within(screen.getByRole('dialog', { name: t('operationpolicy.revokeAdministratorRole', { name: 'Snow' }) }))
      .getByRole('list', { name: EFFECTS }))
      .toHaveTextContent(t('operationpolicy.thisIsYourSignedInAccountConfirmingMayImmediately'));
    expect(sent).toHaveLength(0);
  });

  it('reuses its mutation ID only while the exact outcome is unknown', async () => {
    const sent = stubServer([networkFailure, refused, recorded]);
    await prepare();
    fillReason();

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      const confirm = screen.getByRole('button', { name: CONFIRM_BAN });
      await waitFor(() => expect(confirm).toBeEnabled());
      fireEvent.click(confirm);
      await waitFor(() => expect(sent).toHaveLength(attempt));
    }

    const mutationIds = sent.map((command) => command.body.data.mutationId);
    expect(mutationIds[1]).toBe(mutationIds[0]);
    expect(mutationIds[2]).not.toBe(mutationIds[1]);
  });

  it('keeps a committed result when the projection refresh fails', async () => {
    const sent = stubServer();
    render(
      <PublisherAccountMenu
        onReadModelChanged={vi.fn(async () => { throw new Error('refresh unavailable'); })}
        publisher={publisher}
      />,
    );
    await choose();
    fillReason();

    fireEvent.click(screen.getByRole('button', { name: CONFIRM_BAN }));

    expect(await screen.findByText(t('publishersecurityactionsform.actionRecordedButTheLatestAccountStateCouldNot')))
      .toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(sent).toHaveLength(1);
  });

  it('closes an open action and pauses the menu when the read model becomes stale', async () => {
    stubServer();
    const view = render(<PublisherAccountMenu publisher={publisher} />);
    await choose();
    fillReason();

    view.rerender(<PublisherAccountMenu disabled publisher={publisher} />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: MANAGE_ACCOUNT })).toBeDisabled();
  });

  it('starts a fresh action once the read model is current again', async () => {
    const sent = stubServer();
    const view = render(<PublisherAccountMenu publisher={publisher} />);
    await choose();
    fillReason();
    view.rerender(<PublisherAccountMenu disabled publisher={publisher} />);

    view.rerender(<PublisherAccountMenu publisher={publisher} />);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await choose();
    expect(screen.getByRole('textbox', { name: REASON })).toHaveValue('');
    expect(sent).toHaveLength(0);
  });
});
