/** @vitest-environment jsdom */
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adminMessageListCodec,
  adminNotificationCodec,
  retractNotificationsCommandCodec,
  retractNotificationsResultCodec,
  type AdminMessageList,
} from '@daoyuan/notifications/contracts';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { ADMINISTRATION_TEST_API_PATH, administrationTestSession, AdministrationTestHost } from '../../../testing/administration-host';
import { NotificationAdministrationPage } from './administration-page';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);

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

function serve(respond: (call: Call) => Response | Promise<Response> | undefined) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    const call = { url: new URL(path, 'https://admin.test'), method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) as unknown : undefined };
    calls.push(call);
    return await respond(call) ?? personal([approved, legacy, welcome], 6_912);
  });
  return calls;
}

function mount(searchParams = '?tab=personal') {
  return render(<AdministrationTestHost searchParams={searchParams} runner={test.runner}><NotificationAdministrationPage /></AdministrationTestHost>);
}

/** The cell of `row` under the column headed `column`. */
function cellUnder(table: HTMLElement, row: HTMLElement, column: string): HTMLElement {
  const index = within(table).getAllByRole('columnheader').findIndex((header) => header.textContent?.startsWith(column));
  expect(index).toBeGreaterThanOrEqual(0);
  return within(row).getAllByRole('cell')[index]!;
}

/** The list's count among the page's live regions. */
const announced = () => screen.getAllByRole('status').map((status) => status.textContent);

/** A chip filter's button: its label and the current choice. */
const chip = (label: string, value: string) => `${label}: ${value}`;

const openTable = () => screen.findByRole('table', { name: t('tabPersonal') });

/** The drawer's read of the approved message. */
const detail = (call: Call) => (call.url.pathname.endsWith(approved.id)
  ? Response.json(adminNotificationCodec.encode({
    id: approved.id, title: approved.title, body: '恭喜！\n正在发布。', polls: [], closesAt: null,
    audience: 'personal', publishedAt: approved.publishedAt, contentRevision: 1,
  }))
  : undefined);

const lists = (calls: readonly Call[]) => calls.filter((call) => call.method === 'GET' && call.url.pathname.endsWith('/messages'));

beforeEach(() => { administrationTestSession.key = 'admin-first-session'; });

/** The search delays run on this virtual clock. */
let test: TestRunner;
beforeEach(() => { test = makeTestRunner(); });
// Unmount first: work the tree starts on its way out still needs the runtime.
afterEach(async () => {
  cleanup();
  await test.dispose();
});

afterEach(() => vi.unstubAllGlobals());

describe('personal notifications', () => {
  it('names each recipient with their @username', async () => {
    serve(() => undefined);
    mount();
    const table = await openTable();
    const [first, second] = within(table).getAllByRole('row').slice(1);
    const recipient = cellUnder(table, first!, t('recipientColumn'));
    expect(within(recipient).getByText('清风')).toBeVisible();
    expect(within(recipient).getByText('@qingfeng')).toBeVisible();
    expect(cellUnder(table, second!, t('recipientColumn'))).toHaveTextContent(t('unknownRecipient'));
  });

  it.each([
    [0, review.name, 'senderKind.workflow'],
    [2, baize.name, 'senderKind.administrator'],
  ] as const)('names row %i’s sender %s with its kind', async (index, name, kind) => {
    serve(() => undefined);
    mount();
    const table = await openTable();
    const sender = cellUnder(table, within(table).getAllByRole('row').slice(1)[index]!, t('senderColumn'));
    expect(within(sender).getByText(name)).toBeVisible();
    expect(within(sender).getByText(t(kind))).toBeVisible();
  });

  it.each([
    [0, 'readState.unread'],
    [1, 'readUnknown'],
    [2, 'readState.dismissed'],
  ] as const)('gives row %i’s read state as %s', async (index, key) => {
    serve(() => undefined);
    mount();
    const table = await openTable();
    expect(cellUnder(table, within(table).getAllByRole('row').slice(1)[index]!, t('readColumn')))
      .toHaveTextContent(t(key));
  });

  it('marks an older message without a recorded sender', async () => {
    serve(() => undefined);
    mount();
    const table = await openTable();
    expect(cellUnder(table, within(table).getAllByRole('row').slice(1)[1]!, t('senderColumn')))
      .toHaveTextContent(t('unknownSender'));
  });

  it('counts the messages sent in the default window', async () => {
    serve(() => undefined);
    mount();
    await openTable();
    expect(announced()).toContain(t('sentWindow.7d', { count: '6,912' }));
  });

  it('keeps search, sender, age and read filters in the request', async () => {
    const calls = serve(() => undefined);
    mount();
    await openTable();
    fireEvent.click(within(screen.getByRole('group', { name: t('sentColumn') })).getByRole('button', { name: t('sent7d') }));
    await waitFor(() => expect(Object.fromEntries(lists(calls).at(-1)!.url.searchParams)).toEqual({ sent: '7d' }));
    fireEvent.pointerDown(screen.getByRole('button', { name: chip(t('senderColumn'), t('any')) }), { button: 0, ctrlKey: false });
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: review.name }));
    await waitFor(() => expect(lists(calls).at(-1)!.url.searchParams.get('sender')).toBe(review.key));
    fireEvent.pointerDown(screen.getByRole('button', { name: chip(t('readColumn'), t('any')) }), { button: 0, ctrlKey: false });
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: t('readState.unread') }));
    fireEvent.change(screen.getByRole('searchbox', { name: t('searchPersonal') }), { target: { value: '@qingfeng' } });
    // The search commits once typing pauses.
    await act(() => test.advance('300 millis'));
    await waitFor(() => expect(Object.fromEntries(lists(calls).at(-1)!.url.searchParams))
      .toEqual({ sent: '7d', sender: review.key, read: 'unread', q: '@qingfeng' }));
    expect(screen.getByRole('button', { name: chip(t('senderColumn'), review.name) })).toBeVisible();
  });

  it('keeps typing that follows its own search when the list catches up', async () => {
    const calls = serve(() => undefined);
    mount();
    await openTable();
    const field = screen.getByRole('searchbox', { name: t('searchPersonal') });
    fireEvent.change(field, { target: { value: 'abc ' } });
    await act(() => test.advance('300 millis'));
    await waitFor(() => expect(lists(calls).at(-1)!.url.searchParams.get('q')).toBe('abc'));

    expect(field).toHaveValue('abc ');
  });

  it('confirms a copied notification ID in the open menu', async () => {
    vi.stubGlobal('navigator', Object.assign(Object.create(navigator) as Navigator, { clipboard: { writeText: async () => undefined } }));
    serve(() => undefined);
    mount();
    await openTable();
    fireEvent.pointerDown(screen.getByRole('button', { name: t('moreFor', { title: approved.title }) }), { button: 0, ctrlKey: false });
    const menu = await screen.findByRole('menu');

    fireEvent.click(within(menu).getByRole('menuitem', { name: t('copyId') }));

    expect(await within(menu).findByRole('status')).toHaveTextContent(translate(uiMessages, 'en', 'copied'));
  });

  it('widens a full-page selection to everything matching', async () => {
    serve(() => undefined);
    mount();
    await openTable();

    fireEvent.click(screen.getByRole('checkbox', { name: t('selectPage') }));
    const bar = screen.getByRole('region', { name: t('selection') });
    expect(bar).toHaveTextContent(t('selected', { count: '3' }));
    fireEvent.click(within(bar).getByRole('button', { name: t('selectAll', { count: '6,912' }) }));

    expect(bar).toHaveTextContent(t('allSelected', { count: '6,912' }));
  });

  it('retracts everything matching by filter after confirming the count', async () => {
    let retracted = false;
    const calls = serve((call) => {
      if (call.method === 'POST') { retracted = true; return Response.json(retractNotificationsResultCodec.encode({ retracted: 6_912, remaining: false })); }
      return retracted ? personal([]) : undefined;
    });
    mount();
    await openTable();
    fireEvent.click(screen.getByRole('checkbox', { name: t('selectPage') }));
    const bar = screen.getByRole('region', { name: t('selection') });
    fireEvent.click(within(bar).getByRole('button', { name: t('selectAll', { count: '6,912' }) }));
    fireEvent.click(within(bar).getByRole('button', { name: t('retractAction') }));

    const dialog = await screen.findByRole('dialog', { name: t('retractHeading', { count: '6,912' }) });
    fireEvent.click(within(dialog).getByRole('button', { name: t('retract') }));

    await waitFor(() => expect(announced()).toContain(t('retracted', { count: '6,912' })));
    const post = calls.find((call) => call.method === 'POST')!;
    expect(post.url.pathname).toBe(`${ADMINISTRATION_TEST_API_PATH}/retractions`);
    expect(retractNotificationsCommandCodec.decode(post.body).data.target)
      .toEqual({ type: 'filter', filter: { search: '', sender: null, sent: '7d', read: 'any' } });
  });

  describe('after widening a filter while its rows load', () => {
    /**
     * Opens the list narrowed to one sender, then picks any sender while the wider read is held
     * on the network; `release` answers it with the wider total.
     */
    async function widen() {
      let release!: () => void;
      const held = new Promise<void>((resolve) => { release = resolve; });
      const calls = serve((call) => {
        if (call.method === 'POST') return Response.json(retractNotificationsResultCodec.encode({ retracted: 6_912, remaining: false }));
        if (call.url.searchParams.has('sender')) return personal([approved], 1);
        return held.then(() => personal([approved, legacy, welcome], 6_912));
      });
      mount(`?tab=personal&sender=${encodeURIComponent(review.key)}`);
      await openTable();
      fireEvent.pointerDown(screen.getByRole('button', { name: chip(t('senderColumn'), review.name) }), { button: 0, ctrlKey: false });
      fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitemradio', { name: t('any') }));
      await waitFor(() => expect(lists(calls).at(-1)!.url.searchParams.has('sender')).toBe(false));
      return { calls, release };
    }

    it('holds selection on the narrower filter’s rows until the wider rows arrive', async () => {
      await widen();

      expect(screen.getByRole('checkbox', { name: t('selectMessage', { title: approved.title, recipient: '清风' }) })).toBeDisabled();
      expect(screen.getByRole('checkbox', { name: t('selectPage') })).toBeDisabled();
    });

    it('retracts the wider filter by its own total once its rows arrive', async () => {
      const { calls, release } = await widen();

      release();
      await waitFor(() => expect(screen.getByRole('checkbox', { name: t('selectPage') })).toBeEnabled());
      fireEvent.click(screen.getByRole('checkbox', { name: t('selectPage') }));
      const bar = screen.getByRole('region', { name: t('selection') });
      fireEvent.click(within(bar).getByRole('button', { name: t('selectAll', { count: '6,912' }) }));
      fireEvent.click(within(bar).getByRole('button', { name: t('retractAction') }));
      fireEvent.click(within(await screen.findByRole('dialog', { name: t('retractHeading', { count: '6,912' }) }))
        .getByRole('button', { name: t('retract') }));

      await waitFor(() => expect(calls.some((call) => call.method === 'POST')).toBe(true));
      expect(retractNotificationsCommandCodec.decode(calls.find((call) => call.method === 'POST')!.body).data.target)
        .toEqual({ type: 'filter', filter: { search: '', sender: null, sent: '7d', read: 'any' } });
    });
  });

  it('retracts picked rows by ID and repeats until nothing remains', async () => {
    let rounds = 0;
    const calls = serve((call) => (call.method === 'POST'
      ? Response.json(retractNotificationsResultCodec.encode({ retracted: 1, remaining: ++rounds < 2 }))
      : undefined));
    mount();
    await openTable();
    fireEvent.click(screen.getByRole('checkbox', {
      name: t('selectMessage', { title: legacy.title, recipient: t('unknownRecipient') }),
    }));
    fireEvent.click(within(screen.getByRole('region', { name: t('selection') })).getByRole('button', { name: t('retractAction') }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: t('retractHeading', { count: '1' }) }))
      .getByRole('button', { name: t('retract') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const posts = calls.filter((call) => call.method === 'POST');
    expect(posts).toHaveLength(2);
    expect(retractNotificationsCommandCodec.decode(posts[0]!.body).data.target).toEqual({ type: 'ids', ids: [legacy.id] });
  });

  it('opens one message in the drawer with its body and ID', async () => {
    serve(detail);
    mount();

    fireEvent.click(await screen.findByRole('button', { name: approved.title }));

    const drawer = await screen.findByRole('dialog', { name: approved.title });
    expect(await within(drawer).findByText(/恭喜！/u)).toBeVisible();
    expect(within(drawer).getByText(approved.id)).toBeVisible();
    expect(within(drawer).getByRole('button', { name: t('copyLabel', { label: t('notificationId') }) }))
      .toBeInTheDocument();
  });

  it('narrows the list to the drawer message’s sender and closes the drawer', async () => {
    const calls = serve(detail);
    mount();
    fireEvent.click(await screen.findByRole('button', { name: approved.title }));
    const drawer = await screen.findByRole('dialog', { name: approved.title });

    fireEvent.click(within(drawer).getByRole('button', { name: t('allFromSender') }));

    await waitFor(() => expect(lists(calls).at(-1)!.url.searchParams.get('sender')).toBe(review.key));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
