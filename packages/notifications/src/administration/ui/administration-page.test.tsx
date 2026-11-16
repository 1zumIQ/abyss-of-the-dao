/** @vitest-environment jsdom */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  adminAnnouncementPageCodec,
  adminMessageListCodec,
  adminNotificationCodec,
  adminSenderListCodec,
  deleteNotificationResultCodec,
  notificationErrorCodec,
  type AdminAnnouncementPage,
  type AdminMessageList,
} from '@daoyuan/notifications/contracts';
import {
  ADMINISTRATION_TEST_API_PATH,
  ADMINISTRATION_TEST_FAILURE_ID_HEADER,
  administrationTestSession,
  AdministrationTestHost,
} from '../../../testing/administration-host';
import { NotificationAdministrationPage } from './administration-page';
import { MobileShell } from '@daoyuan/ui/mobile-shell';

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
  return <AdministrationTestHost searchParams={searchParams}><NotificationAdministrationPage /></AdministrationTestHost>;
}

function mount(searchParams?: string) {
  return render(<Management searchParams={searchParams} />);
}

function openRowMenu(title: string) {
  fireEvent.pointerDown(screen.getByRole('button', { name: `More for ${title}` }), { button: 0, ctrlKey: false });
  return screen.getByRole('menu');
}

beforeEach(() => { administrationTestSession.key = 'admin-first-session'; });

afterEach(() => vi.unstubAllGlobals());

describe('notification management', () => {
  it('withholds management actions until access is confirmed and never flashes them on rejection', async () => {
    let resolve!: (response: Response) => void;
    vi.stubGlobal('fetch', () => new Promise<Response>((done) => { resolve = done; }));
    mount();
    // One loading layer from the host under the page head, not a second titled panel.
    expect(screen.getByRole('status', { name: 'Notifications' })).toHaveTextContent('Loading');
    expect(screen.getAllByRole('heading')).toHaveLength(1);
    await act(async () => resolve(Response.json(notificationErrorCodec.encode({ code: 'FORBIDDEN' }), { status: 403 })));
    expect(await screen.findByRole('alert')).toHaveTextContent('can’t manage');
    expect(screen.queryByRole('button', { name: 'New announcement' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Administration navigation' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Return to dashboard' })).toBeVisible();
    fireEvent.click(screen.getByText('Diagnostics'));
    expect(screen.getByText(/Error code.*FORBIDDEN/u)).toBeVisible();
  });

  it.each([
    { failure: 'denied' as const, code: 'FORBIDDEN', description: 'can’t manage', login: false },
    { failure: 'loginRequired' as const, code: 'UNAUTHENTICATED', description: 'Sign in again', login: true },
  ])('shows recovery and diagnostics for server-reported $failure access', ({ failure, code, description, login }) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<AdministrationTestHost><NotificationAdministrationPage accessFailure={failure} /></AdministrationTestHost>);

    expect(screen.getByRole('heading', { name: 'Admin access required' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(description);
    if (login) expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();
    else expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New announcement' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Diagnostics'));
    expect(screen.getByText(new RegExp(`Error code.*${code}`, 'u'))).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps retry available when the initial list request fails', async () => {
    let requests = 0;
    vi.stubGlobal('fetch', async () => (++requests === 1 ? unavailable() : announcements()));
    mount();

    expect(await screen.findByRole('alert')).toHaveTextContent('Try again');
    fireEvent.click(screen.getByText('Diagnostics'));
    expect(screen.getByText(/Error code.*UNAVAILABLE/u)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByText(notification.title)).toBeVisible();
    expect(requests).toBe(2);
  });

  it('lists announcements by publication with their polls, tab counts and an editor for a new one', async () => {
    const requests: string[] = [];
    const poll = { id: '0b3f6f4a-6d5c-4f5d-9a51-6a0f3f5b7c10', title: 'Pick a theme', sender: { key: 'administrator:pub_v1_baize', kind: 'administrator' as const, name: '白泽', username: 'baize' }, pollCount: 2, closesAt: NOW + 86_400_000, publishedAt: NOW - 5_000, edited: false };
    vi.stubGlobal('fetch', async (path: string) => { requests.push(path); return announcements([announcement, poll]); });
    mount();
    const table = await screen.findByRole('table', { name: 'Announcements' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell')[0]!.textContent)).toEqual([`${notification.title}Edited`, `${poll.title}by 白泽`]);
    expect(within(rows[1]!).getByText(/2 polls · open until/u)).toBeVisible();
    expect(within(rows[0]!).getByText('No poll')).toBeVisible();
    expect(within(rows[0]!).getByText(/Not counted/u)).toBeInTheDocument();
    const tabList = screen.getByRole('navigation', { name: 'Notification lists' });
    expect(within(tabList).getByRole('button', { name: /Announcements\s*12/u })).toHaveAttribute('aria-current', 'page');
    expect(within(tabList).getByRole('button', { name: /Personal\s*18,406/u })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('2 announcements');
    expect(requests).toEqual([ADMINISTRATION_TEST_API_PATH]);

    fireEvent.click(screen.getByRole('button', { name: 'New announcement' }));
    expect(await screen.findByRole('button', { name: 'Publish announcement' })).toBeVisible();
    expect(screen.getByLabelText('Title')).toHaveValue('');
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
    const pager = screen.getByRole('navigation', { name: 'Announcements' });
    expect(pager).toHaveTextContent('1–1 of 120 · newest first');
    fireEvent.click(within(pager).getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(requests.at(-1)?.searchParams.get('cursor')).toBe(`${cursor.publishedAt}.${id}`));
    await waitFor(() => expect(pager).toHaveTextContent('51–51 of 120'));
    fireEvent.click(within(pager).getByRole('button', { name: 'Previous page' }));
    await waitFor(() => expect(pager).toHaveTextContent('1–1 of 120'));

    fireEvent.click(within(screen.getByRole('group', { name: 'Polls' })).getByRole('button', { name: 'Voting open' }));
    await waitFor(() => expect(Object.fromEntries(requests.at(-1)!.searchParams)).toEqual({ polls: 'open' }));
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search announcements' }), { target: { value: ' 版本 ' } });
    await waitFor(() => expect(Object.fromEntries(requests.at(-1)!.searchParams)).toEqual({ polls: 'open', q: '版本' }));
    expect(screen.getByRole('status')).toHaveTextContent('120 shown');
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
    const table = await screen.findByRole('table', { name: 'Personal' });
    expect(within(table).getByText(message.title)).toBeVisible();
    // The Personal list opens on the last seven days, as its board draws it.
    expect(requests.at(-1)).toBe(`${ADMINISTRATION_TEST_API_PATH}/messages?sent=7d`);
    expect(screen.getByRole('button', { name: 'New message' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Announcements/u }));
    await waitFor(() => expect(requests.at(-1)).toBe(ADMINISTRATION_TEST_API_PATH));
  });

  it('offers both creation actions in the mobile dock, then yields to the editor', async () => {
    vi.stubGlobal('fetch', async (path: string) => path.endsWith('/senders')
      ? Response.json(adminSenderListCodec.encode({ items: [], now: NOW, tabs }))
      : path.includes('/messages') ? personal() : announcements());
    const view = render(<MobileShell tabs={[]} title="Workshop" linkComponent={() => null}><Management /></MobileShell>);
    expect(await screen.findByRole('toolbar', { name: 'Page actions' })).toBeVisible();
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Page actions' })).getByRole('button', { name: 'New announcement' }));
    expect(await screen.findByRole('button', { name: 'Publish announcement' })).toBeVisible();
    expect(screen.queryByRole('toolbar', { name: 'Page actions' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await screen.findByRole('table', { name: 'Announcements' });
    fireEvent.click(await screen.findByRole('button', { name: /Personal/u }));
    await screen.findByRole('searchbox', { name: 'Search personal notifications' });
    expect(await within(screen.getByRole('toolbar', { name: 'Page actions' })).findByRole('button', { name: 'New message' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: /Senders/u }));
    expect(await screen.findByRole('heading', { name: 'No senders yet' })).toBeVisible();
    expect(screen.queryByRole('toolbar', { name: 'Page actions' })).not.toBeInTheDocument();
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
    fireEvent.click(within(openRowMenu(notification.title)).getByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete notification?' });
    expect(within(dialog).getByText(notification.title)).toBeVisible();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(deleted).toBe(false);
    fireEvent.click(within(openRowMenu(notification.title)).getByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Delete$/ }));
    await waitFor(() => expect(screen.queryByText(notification.title)).not.toBeInTheDocument());
    expect(screen.getAllByRole('status')[0]).toHaveTextContent('Deleted');
  });

  it('keeps a failed list refresh copyable over the loaded rows', async () => {
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    vi.stubGlobal('fetch', async (path: string) => (
      path.includes('polls=') ? unavailable({ [ADMINISTRATION_TEST_FAILURE_ID_HEADER]: failureId }) : announcements()
    ));
    mount();
    expect(await screen.findByText(notification.title)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Ended' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t refresh');
    fireEvent.click(screen.getByText('Diagnostics'));
    const report = screen.getByText(new RegExp(`Diagnostic ID: ${failureId}`, 'u'));
    expect(report).toHaveTextContent('Operation：list_announcements');
    expect(report).not.toHaveTextContent('Outcome');
    expect(screen.getByText(notification.title)).toBeVisible();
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
    fireEvent.click(within(openRowMenu(notification.title)).getByRole('menuitem', { name: 'Delete' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Delete$/ }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Couldn’t confirm deletion.*Retry/u);
    fireEvent.click(within(dialog).getByText('Diagnostics'));
    expect(within(dialog).getByText(/Operation：delete_notification/u)).toHaveTextContent('Outcome：unconfirmed');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Delete$/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getAllByRole('status')[0]).toHaveTextContent('Deleted');
  });

  it('recovers after signing in again when a publication first detects session expiry', async () => {
    let lists = 0;
    vi.stubGlobal('fetch', async (path: string, options?: RequestInit) => {
      if (options?.method === 'POST') return Response.json(notificationErrorCodec.encode({ code: 'UNAUTHENTICATED' }), { status: 401 });
      if (isList(path)) lists++;
      return announcements();
    });
    const view = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'New announcement' }));
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'My update' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish announcement' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign in again');
    expect(screen.queryByRole('button', { name: 'Publish announcement' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();

    administrationTestSession.key = 'admin-second-session';
    view.rerender(<Management />);
    expect(await screen.findByRole('button', { name: 'New announcement' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(lists).toBe(2);
  });
});
