/** @vitest-environment jsdom */
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adminMessageListCodec,
  adminSenderListCodec,
  notificationErrorCodec,
  pauseSenderCommandCodec,
  retractNotificationsCommandCodec,
  retractNotificationsResultCodec,
  type AdminSenderList,
} from '@daoyuan/notifications/contracts';
import { ADMINISTRATION_TEST_API_PATH, administrationTestSession, AdministrationTestHost } from '../../../testing/administration-host';
import { NotificationAdministrationPage } from './administration-page';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);

const NOW = Date.UTC(2026, 10, 15, 12);
const batchId = '9d0e4c1a-2b3c-4d5e-8f60-718293a4b5c6';
const baize = { key: 'administrator:pub_v1_baize', kind: 'administrator' as const, name: '白泽', username: 'baize' };
const review = { key: 'workflow:review-decisions', kind: 'workflow' as const, name: 'Review decisions', username: null };
const tabs = { announcements: 12, personal: 18_406, senders: 1, pausedSenders: 0 };

function senders(paused: boolean): AdminSenderList {
  return {
    items: [
      { sender: review, paused, lastWeek: 3_920, lastSentAt: NOW - 60_000, read: { read: 71, tracked: 100 }, lastBatch: null },
      { sender: baize, paused: false, lastWeek: 5, lastSentAt: NOW - 60_000, read: { read: 5, tracked: 5 }, lastBatch: { batchId, count: 5, sentAt: NOW - 60_000 } },
    ],
    now: NOW,
    tabs: { ...tabs, pausedSenders: paused ? 1 : 0 },
  };
}

type Call = Readonly<{ url: URL; method: string; body: unknown }>;

function serve(respond: (call: Call) => Response | undefined) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    const call = { url: new URL(path, 'https://admin.test'), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) as unknown : undefined };
    calls.push(call);
    return respond(call) ?? Response.json(adminSenderListCodec.encode(senders(false)));
  });
  return calls;
}

function mount() {
  return render(<AdministrationTestHost searchParams="?tab=senders"><NotificationAdministrationPage /></AdministrationTestHost>);
}

/** The cell of `row` under the column headed `column`. */
function cellUnder(table: HTMLElement, row: HTMLElement, column: string): HTMLElement {
  const index = within(table).getAllByRole('columnheader').findIndex((header) => header.textContent === column);
  expect(index).toBeGreaterThanOrEqual(0);
  return within(row).getAllByRole('cell')[index]!;
}

/** The sender table and its workflow and person rows. */
async function senderRows() {
  const table = await screen.findByRole('table', { name: t('tabSenders') });
  const [workflow, person] = within(table).getAllByRole('row').slice(1);
  return { table, workflow: workflow!, person: person! };
}

/** Answers a pause or resume with the list in its new state. */
const toggles = (call: Call) => (call.method === 'PUT'
  ? Response.json(adminSenderListCodec.encode(senders(pauseSenderCommandCodec.decode(call.body).data.paused)))
  : undefined);

/** Answers a retraction and the messages tab; the senders list otherwise. */
const withMessages = (call: Call) => {
  if (call.method === 'POST') return Response.json(retractNotificationsResultCodec.encode({ retracted: 5, remaining: false }));
  if (call.url.pathname.endsWith('/messages')) {
    return Response.json(adminMessageListCodec.encode({ items: [], total: 0, next: null, now: NOW, tabs, senders: [baize] }));
  }
  return undefined;
};

beforeEach(() => { administrationTestSession.key = 'admin-first-session'; });
afterEach(() => vi.unstubAllGlobals());

describe('notification senders', () => {
  it('lists a workflow sender with its kind, weekly volume and read share', async () => {
    serve(() => undefined);
    mount();
    const { table, workflow } = await senderRows();

    const sender = cellUnder(table, workflow, t('senderColumn'));
    expect(within(sender).getByRole('button', { name: review.name })).toBeVisible();
    expect(within(sender).getByText(t('senderKind.workflow'))).toBeVisible();
    expect(cellUnder(table, workflow, t('lastWeekColumn'))).toHaveTextContent('3,920');
    expect(cellUnder(table, workflow, t('readColumn'))).toHaveTextContent(t('readShare', { share: '71' }));
    expect(cellUnder(table, workflow, t('statusColumn'))).toHaveTextContent(t('sending'));
  });

  it('offers no New action on the senders tab', async () => {
    serve(() => undefined);
    mount();
    await senderRows();

    for (const name of [t('newAnnouncement'), t('newMessage')]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });

  // A person sends by hand from New message, so their row reads Manual and has no switch.
  it('marks a person who sends by hand as manual, without a pause switch', async () => {
    serve(() => undefined);
    mount();
    const { table, person } = await senderRows();

    expect(cellUnder(table, person, t('senderColumn')))
      .toHaveTextContent(`${t('senderKind.administrator')} · @${baize.username}`);
    expect(cellUnder(table, person, t('statusColumn'))).toHaveTextContent(t('manual'));
    expect(within(person).queryByRole('button', { name: t('pauseSender', { name: baize.name }) })).toBeNull();
  });

  it('pauses a sender and counts it on the Senders tab', async () => {
    const calls = serve(toggles);
    mount();
    const { table, workflow } = await senderRows();

    fireEvent.click(within(workflow).getByRole('button', { name: t('pauseSender', { name: review.name }) }));

    await waitFor(() => expect(cellUnder(table, workflow, t('statusColumn'))).toHaveTextContent(t('paused')));
    expect(calls.at(-1)!.url.pathname).toBe(`${ADMINISTRATION_TEST_API_PATH}/senders`);
    expect(pauseSenderCommandCodec.decode(calls.at(-1)!.body).data).toEqual({ key: review.key, paused: true });
    expect(screen.getByRole('button', { name: new RegExp(`${t('tabSenders')}\\s*${t('pausedCount', { count: '1' })}`, 'u') }))
      .toBeVisible();
  });

  it('resumes a paused sender', async () => {
    const calls = serve(toggles);
    mount();
    const { table, workflow } = await senderRows();
    fireEvent.click(within(workflow).getByRole('button', { name: t('pauseSender', { name: review.name }) }));
    const resume = await within(workflow).findByRole('button', { name: t('resumeSender', { name: review.name }) });

    fireEvent.click(resume);

    await waitFor(() => expect(cellUnder(table, workflow, t('statusColumn'))).toHaveTextContent(t('sending')));
    expect(pauseSenderCommandCodec.decode(calls.at(-1)!.body).data).toEqual({ key: review.key, paused: false });
  });

  it('retracts the latest send by its batch after confirming its count', async () => {
    const calls = serve(withMessages);
    mount();
    await senderRows();
    fireEvent.pointerDown(screen.getByRole('button', { name: t('moreFor', { title: baize.name }) }), { button: 0, ctrlKey: false });
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: t('retractLastSend') }));

    const dialog = await screen.findByRole('dialog', { name: t('retractHeading', { count: '5' }) });
    fireEvent.click(within(dialog).getByRole('button', { name: t('retract') }));

    await waitFor(() => expect(screen.getAllByRole('status').map((status) => status.textContent))
      .toContain(t('retracted', { count: '5' })));
    expect(retractNotificationsCommandCodec.decode(calls.find((call) => call.method === 'POST')!.body).data.target)
      .toEqual({ type: 'batch', batchId });
  });

  it('keeps the dialog and refreshes the lists when a later round of a retraction fails', async () => {
    let round = 0;
    const calls = serve((call) => {
      if (call.method !== 'POST') return undefined;
      round += 1;
      return round === 1
        ? Response.json(retractNotificationsResultCodec.encode({ retracted: 3, remaining: true }))
        : Response.json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), { status: 503 });
    });
    mount();
    await senderRows();
    fireEvent.pointerDown(screen.getByRole('button', { name: t('moreFor', { title: baize.name }) }), { button: 0, ctrlKey: false });
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: t('retractLastSend') }));
    const dialog = await screen.findByRole('dialog', { name: t('retractHeading', { count: '5' }) });
    const reads = () => calls.filter((call) => call.method === 'GET').length;
    const before = reads();
    fireEvent.click(within(dialog).getByRole('button', { name: t('retract') }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(t('retractUnconfirmed'));
    // The first round removed messages, so the counts behind the dialog are stale.
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });

  it('opens a sender’s messages from its name', async () => {
    const calls = serve(withMessages);
    mount();
    await senderRows();

    fireEvent.click(screen.getByRole('button', { name: baize.name }));

    await waitFor(() => expect(calls.at(-1)!.url.pathname).toBe(`${ADMINISTRATION_TEST_API_PATH}/messages`));
    expect(calls.at(-1)!.url.searchParams.get('sender')).toBe(baize.key);
  });
});
