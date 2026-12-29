/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adminAnnouncementPageCodec,
  adminMessageListCodec,
  adminNotificationCodec,
  adminSenderListCodec,
  deleteNotificationResultCodec,
  notificationErrorCodec,
  notificationRecipientDirectoryCodec,
  notificationSendResultCodec,
  type AdminAnnouncementPage,
  type AdminMessageList,
} from '@daoyuan/notifications/contracts';
import {
  ADMINISTRATION_TEST_API_PATH,
  administrationTestSession,
  AdministrationTestHost,
} from '../../../testing/administration-host';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { NotificationAdministrationPage } from './administration-page';
import { MobileShell } from '@daoyuan/ui/mobile-shell';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { messages } from './messages';
import { uiMessages } from '@daoyuan/ui/messages';

const tUi = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);

const id = '8ca6f7fc-fae0-4469-baf8-59b8fe076d60';
const NOW = Date.UTC(2026, 10, 15, 12);
const notification = { id, title: 'Community update', body: 'News', polls: [], closesAt: null, audience: 'global' as const, publishedAt: NOW - 1_000, contentRevision: 2 };
const announcement = { id, title: notification.title, sender: null, pollCount: 0, closesAt: null, publishedAt: notification.publishedAt, edited: true };
const tabs = { announcements: 12, personal: 18_406, senders: 2, pausedSenders: 0 };

function announcements(items: AdminAnnouncementPage['items'] = [announcement], overrides: Partial<AdminAnnouncementPage> = {}): Response {
  return Response.json(adminAnnouncementPageCodec.encode({ items, total: items.length, next: null, now: NOW, tabs, ...overrides }));
}
function personal(items: AdminMessageList['items'] = []): Response {
  return Response.json(adminMessageListCodec.encode({ items, total: items.length, next: null, now: NOW, tabs, senders: [] }));
}
const unavailable = (headers: Record<string, string> = {}) => Response.json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), { status: 503, headers });

function isList(path: string): boolean {
  const { pathname } = new URL(path, 'https://admin.test');
  return pathname === ADMINISTRATION_TEST_API_PATH || pathname === `${ADMINISTRATION_TEST_API_PATH}/messages`;
}

function Management({ searchParams }: Readonly<{ searchParams?: string }>) {
  return <AdministrationTestHost searchParams={searchParams} runner={test.runner}><NotificationAdministrationPage /></AdministrationTestHost>;
}

function mount(searchParams?: string) {
  return render(<Management searchParams={searchParams} />);
}

function openRowMenu(title: string) {
  fireEvent.pointerDown(screen.getByRole('button', { name: `More for ${title}` }), { button: 0, ctrlKey: false });
  return screen.getByRole('menu');
}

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

describe('notification management', () => {
  it('withholds management actions until access is confirmed and never flashes them on rejection', async () => {
    let resolve!: (response: Response) => void;
    vi.stubGlobal('fetch', () => new Promise<Response>((done) => { resolve = done; }));
    mount();
    // One loading layer from the host under the page head, not a second titled panel.
    expect(screen.getByRole('status', { name: t('title') })).toHaveTextContent(t('loading'));
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    await act(async () => resolve(Response.json(notificationErrorCodec.encode({ code: 'FORBIDDEN' }), { status: 403 })));
    expect(await screen.findByRole('alert', { name: 'Data failure' })).toHaveTextContent('Code: FORBIDDEN');
    expect(screen.queryByRole('button', { name: t('newAnnouncement') })).not.toBeInTheDocument();
    // The refusal stays inside the frame, under the page head.
    expect(screen.getByRole('navigation', { name: 'Administration navigation' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: t('title') })).toBeVisible();
  });

  it.each([
    { failure: 'denied' as const, code: 'FORBIDDEN' },
    { failure: 'loginRequired' as const, code: 'UNAUTHENTICATED' },
  ])('hands a server-reported $failure refusal to the delivery inside the frame', ({ failure, code }) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<AdministrationTestHost><NotificationAdministrationPage accessFailure={failure} /></AdministrationTestHost>);

    expect(screen.getByRole('navigation', { name: 'Administration navigation' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: t('title') })).toBeVisible();
    const state = screen.getByRole('alert', { name: 'Data failure' });
    expect(state).toHaveTextContent(`Code: ${code}`);
    // No request of its own to retry: the delivery reloads the page.
    expect(within(state).getByRole('button', { name: 'Reload page' })).toBeVisible();
    expect(screen.queryByRole('button', { name: t('newAnnouncement') })).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps retry available when the initial list request fails', async () => {
    let requests = 0;
    vi.stubGlobal('fetch', async () => (++requests === 1 ? unavailable() : announcements()));
    mount();

    const state = await screen.findByRole('alert', { name: 'Data failure' });
    expect(state).toHaveTextContent('Code: UNAVAILABLE');
    fireEvent.click(within(state).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(notification.title)).toBeVisible();
    expect(requests).toBe(2);
  });

  it('lists announcements by publication with their polls, tab counts and an editor for a new one', async () => {
    const requests: string[] = [];
    const poll = { id: '0b3f6f4a-6d5c-4f5d-9a51-6a0f3f5b7c10', title: 'Pick a theme', sender: { key: 'administrator:pub_v1_baize', kind: 'administrator' as const, name: '白泽', username: 'baize' }, pollCount: 2, closesAt: NOW + 86_400_000, publishedAt: NOW - 5_000, edited: false };
    vi.stubGlobal('fetch', async (path: string) => { requests.push(path); return announcements([announcement, poll]); });
    mount();
    const table = await screen.findByRole('table', { name: t('tabAnnouncements') });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell')[0]!.textContent)).toEqual([`${notification.title}Edited`, `${poll.title}by 白泽`]);
    expect(within(rows[1]!).getByText(/2 polls · open until/u)).toBeVisible();
    expect(within(rows[0]!).getByText(t('pollsNone'))).toBeVisible();
    expect(within(rows[0]!).getByText(t('readNotCounted'))).toBeInTheDocument();
    const tabList = screen.getByRole('navigation', { name: t('tabs') });
    expect(within(tabList).getByRole('button', { name: /Announcements\s*12/u })).toHaveAttribute('aria-current', 'page');
    expect(within(tabList).getByRole('button', { name: /Personal\s*18,406/u })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(t('announcementTotal', { count: '2' }));
    expect(requests).toEqual([ADMINISTRATION_TEST_API_PATH]);

    fireEvent.click(screen.getByRole('button', { name: t('newAnnouncement') }));
    expect(await screen.findByRole('button', { name: t('publishAnnouncement') })).toBeVisible();
    expect(screen.getByLabelText(t('notificationTitle'))).toHaveValue('');
  });

  it('applies the poll filter at once and a search once typing pauses, from the first page', async () => {
    const requests: URL[] = [];
    const cursor = { publishedAt: NOW - 9_000, id };
    vi.stubGlobal('fetch', async (path: string) => {
      const url = new URL(path, 'https://admin.test');
      requests.push(url);
      return announcements([announcement], { total: 120, next: url.searchParams.has('cursor') ? null : cursor });
    });
    mount();
    await screen.findByText(notification.title);
    const pager = screen.getByRole('navigation', { name: t('tabAnnouncements') });
    expect(pager).toHaveTextContent(t('range', { first: '1', last: '1', total: '120' }));
    fireEvent.click(within(pager).getByRole('button', { name: t('next') }));
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('cursor')).toBe(`${cursor.publishedAt}.${id}`));
    await waitFor(() => expect(pager).toHaveTextContent('51–51 of 120'));
    fireEvent.click(within(pager).getByRole('button', { name: t('previous') }));
    await waitFor(() => expect(pager).toHaveTextContent('1–1 of 120'));

    fireEvent.click(within(screen.getByRole('group', { name: t('pollsFilter') })).getByRole('button', { name: t('pollsOpen') }));
    await waitFor(() => expect(Object.fromEntries(requests.at(-1)!.searchParams)).toEqual({ polls: 'open' }));
    fireEvent.change(screen.getByRole('searchbox', { name: t('searchAnnouncements') }), { target: { value: ' 版本 ' } });
    // The search commits once typing pauses.
    await act(() => test.advance('300 millis'));
    await waitFor(() => expect(Object.fromEntries(requests.at(-1)!.searchParams)).toEqual({ polls: 'open', q: '版本' }));
    expect(screen.getByRole('status')).toHaveTextContent(t('shown', { count: '120' }));
  });

  it('switches to the personal list and drops the announcement filters', async () => {
    const requests: string[] = [];
    const message = { id, title: 'Your work was approved', publishedAt: NOW - 60_000, recipientDiscordId: null, sender: null, batchId: null, read: null, recipient: null };
    vi.stubGlobal('fetch', async (path: string) => {
      requests.push(path);
      return path.includes('/messages') ? personal([message]) : announcements();
    });
    mount('?polls=open');
    await screen.findByText(notification.title);
    expect(requests).toEqual([`${ADMINISTRATION_TEST_API_PATH}?polls=open`]);
    fireEvent.click(screen.getByRole('button', { name: /Personal/u }));
    const table = await screen.findByRole('table', { name: t('tabPersonal') });
    expect(within(table).getByText(message.title)).toBeVisible();
    // The Personal list opens on the last seven days, as its board draws it.
    expect(requests.at(-1)).toBe(`${ADMINISTRATION_TEST_API_PATH}/messages?sent=7d`);
    expect(screen.getByRole('button', { name: t('newMessage') })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Announcements/u }));
    await waitFor(() => expect(requests.at(-1)).toBe(ADMINISTRATION_TEST_API_PATH));
  });

  it('offers both creation actions in the mobile dock, then yields to the editor', async () => {
    vi.stubGlobal('fetch', async (path: string) => path.endsWith('/senders')
      ? Response.json(adminSenderListCodec.encode({ items: [], now: NOW, tabs }))
      : path.includes('/messages') ? personal() : announcements());
    const view = render(<MobileShell tabs={[]} title="Workshop" linkComponent={() => null}><Management /></MobileShell>);
    expect(await screen.findByRole('toolbar', { name: tUi('pageActions') })).toBeVisible();
    fireEvent.click(within(screen.getByRole('toolbar', { name: tUi('pageActions') })).getByRole('button', { name: t('newAnnouncement') }));
    expect(await screen.findByRole('button', { name: t('publishAnnouncement') })).toBeVisible();
    expect(screen.queryByRole('toolbar', { name: tUi('pageActions') })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('cancel') }));
    await screen.findByRole('table', { name: t('tabAnnouncements') });
    fireEvent.click(await screen.findByRole('button', { name: /Personal/u }));
    await screen.findByRole('searchbox', { name: t('searchPersonal') });
    expect(await within(screen.getByRole('toolbar', { name: tUi('pageActions') })).findByRole('button', { name: t('newMessage') })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Senders/u }));
    expect(await screen.findByRole('heading', { name: t('emptySendersTitle') })).toBeVisible();
    expect(screen.queryByRole('toolbar', { name: tUi('pageActions') })).not.toBeInTheDocument();
    view.unmount();
  });

  it('cancels deletion without changing the notification, then removes it after confirmation', async () => {
    let deleted = false;
    vi.stubGlobal('fetch', async (path: string, options?: RequestInit) => {
      if (options?.method === 'DELETE') { deleted = true; return Response.json(deleteNotificationResultCodec.encode({ id })); }
      if (isList(path)) return announcements(deleted ? [] : [announcement]);
      return Response.json(adminNotificationCodec.encode(notification));
    });
    mount();
    await screen.findByText(notification.title);
    fireEvent.click(within(openRowMenu(notification.title)).getByRole('menuitem', { name: t('delete') }));
    const dialog = await screen.findByRole('dialog', { name: t('deleteHeading') });
    expect(within(dialog).getByText(notification.title)).toBeVisible();
    fireEvent.click(within(dialog).getByRole('button', { name: t('cancel') }));
    expect(deleted).toBe(false);
    fireEvent.click(within(openRowMenu(notification.title)).getByRole('menuitem', { name: t('delete') }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Delete$/ }));
    await waitFor(() => expect(screen.queryByText(notification.title)).not.toBeInTheDocument());
    expect(screen.getAllByRole('status')[0]).toHaveTextContent(t('deleted'));
  });

  it('keeps the loaded rows readable with their actions paused while the filters stay usable after a failed refresh', async () => {
    let failing = true;
    vi.stubGlobal('fetch', async (path: string) => (path.includes('polls=') && failing ? unavailable() : announcements()));
    mount();
    expect(await screen.findByText(notification.title)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: t('pollsEnded') }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t refresh the list: UNAVAILABLE');
    expect(screen.getByText(notification.title)).toBeVisible();
    expect(screen.getByRole('button', { name: `More for ${notification.title}` })).toBeDisabled();
    expect(screen.getByRole('button', { name: t('pollsEnded') })).toBeEnabled();

    failing = false;
    fireEvent.click(screen.getByRole('button', { name: t('retry') }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: `More for ${notification.title}` })).toBeEnabled();
  });

  it('closes an open row menu when a refresh fails, so it cannot act on stale rows', async () => {
    vi.stubGlobal('fetch', async (path: string) => (path.includes('polls=') ? unavailable() : announcements()));
    mount();
    await screen.findByText(notification.title);
    openRowMenu(notification.title);
    expect(screen.getByRole('menuitem', { name: t('delete') })).toBeVisible();

    // The open menu hides the page from assistive technology while the filter still answers.
    fireEvent.click(screen.getByRole('button', { name: t('pollsEnded'), hidden: true }));
    await screen.findByRole('alert', { hidden: true });

    await waitFor(() => expect(screen.queryByRole('menuitem')).not.toBeInTheDocument());
  });

  it('keeps a failed deletion visible and allows retrying the same item', async () => {
    let attempts = 0;
    vi.stubGlobal('fetch', async (path: string, options?: RequestInit) => {
      if (options?.method === 'DELETE') {
        attempts++;
        return attempts === 1 ? unavailable() : Response.json(deleteNotificationResultCodec.encode({ id }));
      }
      if (isList(path)) return announcements(attempts > 1 ? [] : [announcement]);
      return Response.json(adminNotificationCodec.encode(notification));
    });
    mount();
    await screen.findByText(notification.title);
    fireEvent.click(within(openRowMenu(notification.title)).getByRole('menuitem', { name: t('delete') }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Delete$/ }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Couldn’t confirm deletion.*Retry/u);
    fireEvent.click(within(dialog).getByText('Diagnostics'));
    const report = within(dialog).getByText(/Operation: notifications_remove/u);
    expect(report.textContent?.split('\n')).toEqual(expect.arrayContaining(['Code: UNAVAILABLE', 'Outcome: unknown']));
    fireEvent.click(within(dialog).getByRole('button', { name: /^Delete$/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getAllByRole('status')[0]).toHaveTextContent(t('deleted'));
  });

  it('refreshes the list after sending without reloading the closing recipient directory', async () => {
    let people = 0;
    let sent = false;
    vi.stubGlobal('fetch', async (path: string, options?: RequestInit) => {
      if (options?.method === 'POST') {
        sent = true;
        return Response.json(notificationSendResultCodec.encode({ batchId: id, count: 1, first: notification }));
      }
      if (isList(path)) return announcements(sent ? [announcement] : []);
      people++;
      return Response.json(notificationRecipientDirectoryCodec.encode({
        people: [], roles: { admin: 1, moderator: 0 },
        sender: { key: 'administrator:demo', kind: 'administrator', name: 'Demo', username: null },
      }));
    });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: t('newAnnouncement') }));
    fireEvent.change(await screen.findByLabelText(t('notificationTitle')), { target: { value: notification.title } });
    fireEvent.click(screen.getByRole('button', { name: t('publishAnnouncement') }));
    expect(await screen.findByText(notification.title)).toBeVisible();
    expect(people).toBe(1);
  });

  it('recovers after signing in again when a publication first detects session expiry', async () => {
    let lists = 0;
    vi.stubGlobal('fetch', async (path: string, options?: RequestInit) => {
      if (options?.method === 'POST') return Response.json(notificationErrorCodec.encode({ code: 'UNAUTHENTICATED' }), { status: 401 });
      if (isList(path)) lists++;
      return announcements();
    });
    const view = mount();
    fireEvent.click(await screen.findByRole('button', { name: t('newAnnouncement') }));
    fireEvent.change(await screen.findByLabelText(t('notificationTitle')), { target: { value: 'My update' } });
    fireEvent.click(screen.getByRole('button', { name: t('publishAnnouncement') }));
    expect(await screen.findByRole('alert', { name: 'Data failure' })).toHaveTextContent('Code: UNAUTHENTICATED');
    expect(screen.queryByRole('button', { name: t('publishAnnouncement') })).not.toBeInTheDocument();

    administrationTestSession.key = 'admin-second-session';
    view.rerender(<Management />);
    expect(await screen.findByRole('button', { name: t('newAnnouncement') })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(lists).toBe(2);
  });
});
