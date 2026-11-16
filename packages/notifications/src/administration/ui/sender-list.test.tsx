/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adminMessageListCodec,
  adminSenderListCodec,
  pauseSenderCommandCodec,
  retractNotificationsCommandCodec,
  retractNotificationsResultCodec,
  type AdminSenderList,
} from '@daoyuan/notifications/contracts';
import { ADMINISTRATION_TEST_API_PATH, administrationTestSession, AdministrationTestHost } from '../../../testing/administration-host';
import { NotificationAdministrationPage } from './administration-page';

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

beforeEach(() => { administrationTestSession.key = 'admin-first-session'; });
afterEach(() => vi.unstubAllGlobals());

describe('notification senders', () => {
  it('lists each sender with its weekly volume and read share, and pauses and resumes it', async () => {
    const calls = serve((call) => (call.method === 'PUT'
      ? Response.json(adminSenderListCodec.encode(senders(pauseSenderCommandCodec.decode(call.body).data.paused)))
      : undefined));
    mount();
    const table = await screen.findByRole('table', { name: 'Senders' });
    const [row, person] = within(table).getAllByRole('row').slice(1);
    expect(row).toHaveTextContent('Review decisionsWorkflow');
    expect(row).toHaveTextContent('3,920');
    expect(row).toHaveTextContent('71%');
    expect(within(row!).getByText('Sending')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^New/u })).not.toBeInTheDocument();
    // A person sends by hand from New message, so their row reads Manual and has no switch.
    expect(person).toHaveTextContent('白泽Administrator · @baize');
    expect(within(person!).getByText('Manual')).toBeVisible();
    expect(within(person!).queryByRole('button', { name: 'Pause 白泽' })).toBeNull();

    fireEvent.click(within(row!).getByRole('button', { name: 'Pause Review decisions' }));
    expect(await within(row!).findByText('Paused')).toBeVisible();
    expect(pauseSenderCommandCodec.decode(calls.at(-1)!.body).data).toEqual({ key: review.key, paused: true });
    expect(calls.at(-1)!.url.pathname).toBe(`${ADMINISTRATION_TEST_API_PATH}/senders`);
    expect(screen.getByRole('button', { name: /Senders\s*1 paused/u })).toBeVisible();
    fireEvent.click(within(row!).getByRole('button', { name: 'Resume Review decisions' }));
    expect(await within(row!).findByText('Sending')).toBeVisible();
  });

  it('retracts the latest send after confirming its count, and opens the sender\'s messages', async () => {
    const calls = serve((call) => {
      if (call.method === 'POST') return Response.json(retractNotificationsResultCodec.encode({ retracted: 5, remaining: false }));
      if (call.url.pathname.endsWith('/messages')) {
        return Response.json(adminMessageListCodec.encode({ items: [], total: 0, next: null, now: NOW, tabs, senders: [baize] }));
      }
      return undefined;
    });
    mount();
    await screen.findByRole('table', { name: 'Senders' });
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More for 白泽' }), { button: 0, ctrlKey: false });
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Retract latest send…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Retract 5 notifications?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retract' }));
    await waitFor(() => expect(screen.getAllByRole('status')[0]).toHaveTextContent('5 notifications retracted.'));
    expect(retractNotificationsCommandCodec.decode(calls.find((call) => call.method === 'POST')!.body).data.target).toEqual({ type: 'batch', batchId });

    fireEvent.click(screen.getByRole('button', { name: '白泽' }));
    await waitFor(() => expect(calls.at(-1)!.url.pathname).toBe(`${ADMINISTRATION_TEST_API_PATH}/messages`));
    expect(calls.at(-1)!.url.searchParams.get('sender')).toBe(baize.key);
  });
});
