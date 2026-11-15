/** @vitest-environment jsdom */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adminMessageListCodec,
  adminNotificationCodec,
  retractNotificationsCommandCodec,
  retractNotificationsResultCodec,
  type AdminMessageList,
} from '@daoyuan/notifications/contracts';
import { ADMINISTRATION_TEST_API_PATH, administrationTestSession, AdministrationTestHost } from '../../../testing/administration-host';
import { NotificationAdministrationPage } from './administration-page';

const NOW = Date.UTC(2026, 10, 15, 12);
const review = { key: 'workflow:review', kind: 'workflow' as const, name: 'Review decisions', username: null };
const baize = { key: 'administrator:pub_v1_baize', kind: 'administrator' as const, name: '白泽', username: 'baize' };
const batchId = '9d0e4c1a-2b3c-4d5e-8f60-718293a4b5c6';
const id = (number: number) => `30000000-0000-4000-8000-${String(number).padStart(12, '0')}`;
const approved = {
  id: id(1), title: '你的作品已通过审核', publishedAt: NOW - 60_000, recipientDiscordId: '100000000000000001', sender: review, batchId, read: 'unread' as const,
  recipient: { publisherId: 'pub_v1_qingfeng', displayName: '清风', username: 'qingfeng' },
};
const legacy = { id: id(2), title: 'Before senders', publishedAt: NOW - 120_000, recipientDiscordId: null, sender: null, batchId: null, read: null, recipient: null };
const welcome = { id: id(3), title: '欢迎加入审核组', publishedAt: NOW - 180_000, recipientDiscordId: '100000000000000002', sender: baize, batchId: id(9), read: 'dismissed' as const, recipient: null };

function personal(items: AdminMessageList['items'], total = items.length): Response {
  return Response.json(adminMessageListCodec.encode({
    items, total, next: null, now: NOW, tabs: { announcements: 3, personal: total, senders: 2, pausedSenders: 0 }, senders: [baize, review],
  }));
}

type Call = Readonly<{ url: URL; method: string; body: unknown }>;

function serve(respond: (call: Call) => Response | undefined) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    const call = { url: new URL(path, 'https://admin.test'), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) as unknown : undefined };
    calls.push(call);
    return respond(call) ?? personal([approved, legacy, welcome], 6_912);
  });
  return calls;
}

function mount() {
  return render(<AdministrationTestHost searchParams="?tab=personal"><NotificationAdministrationPage /></AdministrationTestHost>);
}

const lists = (calls: readonly Call[]) => calls.filter((call) => call.method === 'GET' && call.url.pathname.endsWith('/messages'));

beforeEach(() => { administrationTestSession.key = 'admin-first-session'; });
afterEach(() => vi.unstubAllGlobals());

describe('personal notifications', () => {
  it('names recipients and senders, and marks what is not recorded for older messages', async () => {
    serve(() => undefined);
    mount();
    const table = await screen.findByRole('table', { name: 'Personal' });
    const [first, second, third] = within(table).getAllByRole('row').slice(1);
    expect(first).toHaveTextContent('清风@qingfeng');
    expect(first).toHaveTextContent('Review decisionsWorkflow');
    expect(within(first!).getByText('Unread')).toBeVisible();
    expect(second).toHaveTextContent('Unknown recipient');
    expect(second).toHaveTextContent('Unknown sender');
    expect(second).toHaveTextContent('Not recorded');
    expect(third).toHaveTextContent('白泽Administrator');
    expect(third).toHaveTextContent('Dismissed');
    expect(screen.getByRole('status')).toHaveTextContent('6,912 personal notifications');
  });

  it('keeps search, sender, age and read filters in the request', async () => {
    const calls = serve(() => undefined);
    mount();
    await screen.findByRole('table', { name: 'Personal' });
    fireEvent.click(within(screen.getByRole('group', { name: 'Sent' })).getByRole('button', { name: '7 days' }));
    await waitFor(() => expect(Object.fromEntries(lists(calls).at(-1)!.url.searchParams)).toEqual({ sent: '7d' }));
    fireEvent.pointerDown(screen.getByRole('button', { name: /^Sender:/u }), { button: 0, ctrlKey: false });
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: 'Review decisions' }));
    await waitFor(() => expect(lists(calls).at(-1)!.url.searchParams.get('sender')).toBe(review.key));
    fireEvent.pointerDown(screen.getByRole('button', { name: /^Read:/u }), { button: 0, ctrlKey: false });
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: 'Unread' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search personal notifications' }), { target: { value: '@qingfeng' } });
    await waitFor(() => expect(Object.fromEntries(lists(calls).at(-1)!.url.searchParams))
      .toEqual({ sent: '7d', sender: review.key, read: 'unread', q: '@qingfeng' }));
    expect(screen.getByRole('button', { name: /^Sender: Review decisions/u })).toBeVisible();
  });

  it('widens a full-page selection to everything matching and retracts it by filter after confirming the count', async () => {
    let retracted = false;
    const calls = serve((call) => {
      if (call.method === 'POST') { retracted = true; return Response.json(retractNotificationsResultCodec.encode({ retracted: 6_912, remaining: false })); }
      return retracted ? personal([]) : undefined;
    });
    mount();
    await screen.findByRole('table', { name: 'Personal' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select this page' }));
    const bar = screen.getByRole('region', { name: 'Selection' });
    expect(bar).toHaveTextContent('3 selected');
    fireEvent.click(within(bar).getByRole('button', { name: 'Select all 6,912 matching' }));
    expect(bar).toHaveTextContent('All 6,912 matching selected');
    fireEvent.click(within(bar).getByRole('button', { name: 'Retract…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Retract 6,912 notifications?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Retract' }));
    await waitFor(() => expect(screen.getAllByRole('status')[0]).toHaveTextContent('6,912 notifications retracted.'));
    const post = calls.find((call) => call.method === 'POST')!;
    expect(post.url.pathname).toBe(`${ADMINISTRATION_TEST_API_PATH}/retractions`);
    expect(retractNotificationsCommandCodec.decode(post.body).data.target)
      .toEqual({ type: 'filter', filter: { search: '', sender: null, sent: 'all', read: 'any' } });
  });

  it('retracts picked rows by ID and repeats until nothing remains', async () => {
    let rounds = 0;
    const calls = serve((call) => (call.method === 'POST'
      ? Response.json(retractNotificationsResultCodec.encode({ retracted: 1, remaining: ++rounds < 2 }))
      : undefined));
    mount();
    await screen.findByRole('table', { name: 'Personal' });
    fireEvent.click(screen.getByRole('checkbox', { name: `Select “${legacy.title}” to Unknown recipient` }));
    fireEvent.click(within(screen.getByRole('region', { name: 'Selection' })).getByRole('button', { name: 'Retract…' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Retract 1 notifications?' })).getByRole('button', { name: 'Retract' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const posts = calls.filter((call) => call.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(retractNotificationsCommandCodec.decode(posts[0]!.body).data.target).toEqual({ type: 'ids', ids: [legacy.id] });
  });

  it('opens one message in the drawer with its body and narrows the list to its sender', async () => {
    const calls = serve((call) => (call.url.pathname.endsWith(approved.id)
      ? Response.json(adminNotificationCodec.encode({ id: approved.id, title: approved.title, body: '恭喜！\n正在发布。', polls: [], closesAt: null, audience: 'personal', publishedAt: approved.publishedAt, contentRevision: 1 }))
      : undefined));
    mount();
    fireEvent.click(await screen.findByRole('button', { name: approved.title }));
    const drawer = await screen.findByRole('dialog', { name: approved.title });
    expect(await within(drawer).findByText(/恭喜！/u)).toBeVisible();
    expect(within(drawer).getByText('Notification ID').parentElement).toHaveTextContent(approved.id);
    expect(within(drawer).getByText('Send ID').parentElement).toHaveTextContent(batchId);
    fireEvent.click(within(drawer).getByRole('button', { name: 'All from this sender' }));
    await waitFor(() => expect(lists(calls).at(-1)!.url.searchParams.get('sender')).toBe(review.key));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
