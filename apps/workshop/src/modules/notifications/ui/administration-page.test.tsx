/** @vitest-environment jsdom */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adminNotificationCodec, adminNotificationListCodec, deleteNotificationResultCodec, notificationErrorCodec } from '@daoyuan/notifications/contracts';
import { NotificationAdministrationPage } from './administration-page';

const auth = vi.hoisted(() => ({ sessionKey: 'admin-first-session' }));
vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({ snapshot: { session: { sessionKey: auth.sessionKey } } }),
}));
vi.mock('@daoyuan/workshop-client/shell/LoginAction', () => ({
  LoginAction: () => <button>Sign in</button>,
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const id = '8ca6f7fc-fae0-4469-baf8-59b8fe076d60';
const notification = { id, title: 'Community update', body: 'News', polls: [], closesAt: null, audience: 'global' as const, publishedAt: 1, contentRevision: 2 };
const summary = { id, title: notification.title, audience: notification.audience };
const list = (items = [summary], hasMore = false) => Response.json(adminNotificationListCodec.encode({ items, page: 0, hasMore }));

function Management() {
  return <WorkshopDataProvider scopeKey={auth.sessionKey}><NotificationAdministrationPage /></WorkshopDataProvider>;
}

function mount() {
  return render(<Management />);
}

beforeEach(() => { auth.sessionKey = 'admin-first-session'; });

afterEach(() => vi.unstubAllGlobals());

describe('notification management', () => {
  it('withholds management actions until access is confirmed and never flashes them on rejection', async () => {
    let resolve!: (response: Response) => void;
    vi.stubGlobal('fetch', () => new Promise<Response>((done) => { resolve = done; }));
    mount();
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(screen.queryByRole('button', { name: 'New notification' })).not.toBeInTheDocument();
    await act(async () => resolve(Response.json(notificationErrorCodec.encode({ code: 'FORBIDDEN' }), { status: 403 })));
    expect(await screen.findByRole('alert')).toHaveTextContent('permission');
    expect(screen.queryByRole('button', { name: 'New notification' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Administration navigation' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Return to creation center' })).toHaveAttribute('href', '/workshop/dashboard');
    expect(screen.getByRole('link', { name: 'Return to public directory' })).toHaveAttribute('href', '/workshop');
    fireEvent.click(screen.getByText('Diagnostics'));
    expect(screen.getByText(/Error code.*FORBIDDEN/u)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Copy diagnostics' })).toBeVisible();
  });

  it.each([
    { failure: 'denied' as const, code: 'FORBIDDEN', description: 'permission', login: false },
    { failure: 'loginRequired' as const, code: 'UNAUTHENTICATED', description: 'sign in again', login: true },
  ])('shows recovery and diagnostics for server-reported $failure access', ({ failure, code, description, login }) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<NotificationAdministrationPage accessFailure={failure} />);

    expect(screen.getByRole('heading', { name: 'Administrator access required' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(description);
    if (login) expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();
    else expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New notification' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Diagnostics'));
    expect(screen.getByText(new RegExp(`Error code.*${code}`, 'u'))).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps retry available when the initial notification request fails', async () => {
    let requests = 0;
    vi.stubGlobal('fetch', async () => {
      requests++;
      return requests === 1 ? Response.json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), { status: 503 }) : list();
    });
    mount();

    expect(await screen.findByRole('alert')).toHaveTextContent('Try again');
    fireEvent.click(screen.getByText('Diagnostics'));
    expect(screen.getByText(/Error code.*UNAVAILABLE/u)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByRole('heading', { name: notification.title })).toBeVisible();
    expect(requests).toBe(2);
  });

  it('loads only the requested page and lets an administrator start a notification', async () => {
    const requests: string[] = [];
    vi.stubGlobal('fetch', async (path: string) => { requests.push(path); return list(); });
    mount();
    await screen.findByRole('heading', { name: notification.title });
    expect(requests).toEqual(['/workshop/api/admin/notifications?page=0']);
    expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'New notification' }));
    expect(await screen.findByRole('button', { name: 'Publish notification' })).toBeVisible();
    expect(screen.getByLabelText('Title')).toHaveValue('');
  });

  it('cancels deletion without changing the notification, then removes it after confirmation', async () => {
    let deleted = false;
    vi.stubGlobal('fetch', async (path: string, options?: RequestInit) => {
      if (options?.method === 'DELETE') { deleted = true; return Response.json(deleteNotificationResultCodec.encode({ id })); }
      if (path.includes('?page=')) return list(deleted ? [] : [summary]);
      return Response.json(adminNotificationCodec.encode(notification));
    });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: `Delete: ${notification.title}` }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete notification?' });
    expect(within(dialog).getByText(notification.title)).toBeVisible();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(deleted).toBe(false);
    expect(screen.getByRole('heading', { name: notification.title })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: `Delete: ${notification.title}` }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Delete$/ }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: notification.title })).not.toBeInTheDocument());
    expect(screen.getByRole('status')).toHaveTextContent('deleted');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Published notifications' })).toHaveFocus());
  });

  it('keeps a failed list refresh copyable over the loaded list', async () => {
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    let listRequests = 0;
    vi.stubGlobal('fetch', async (path: string) => {
      if (path.includes('?page=')) {
        listRequests++;
        if (listRequests > 1) {
          return Response.json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), { status: 503, headers: { 'X-Workshop-Failure-Id': failureId } });
        }
        return list();
      }
      return Response.json(adminNotificationCodec.encode(notification));
    });
    mount();
    expect(await screen.findByRole('heading', { name: notification.title })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be refreshed');
    fireEvent.click(screen.getByText('Diagnostics'));
    const report = screen.getByText(new RegExp(`Diagnostic ID: ${failureId}`, 'u'));
    expect(report).toHaveTextContent('Operation：list_notifications');
    expect(report).not.toHaveTextContent('Outcome');
    expect(screen.getByRole('heading', { name: notification.title })).toBeVisible();
  });

  it('keeps a failed deletion visible and allows retrying the same item', async () => {
    let attempts = 0;
    vi.stubGlobal('fetch', async (path: string, options?: RequestInit) => {
      if (options?.method === 'DELETE') {
        attempts++;
        if (attempts === 1) return Response.json(notificationErrorCodec.encode({ code: 'DISCOVERY_UPDATE_FAILED' }), { status: 503 });
        return Response.json(deleteNotificationResultCodec.encode({ id }));
      }
      if (path.includes('?page=')) return list(attempts > 1 ? [] : [summary]);
      return Response.json(adminNotificationCodec.encode(notification));
    });
    mount();
    fireEvent.click(await screen.findByRole('button', { name: `Delete: ${notification.title}` }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /^Delete$/ }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/deleted, but recipients may still see it.*Try again/u);
    fireEvent.click(within(dialog).getByText('Diagnostics'));
    expect(within(dialog).getByText(/Operation：delete_notification/u)).toHaveTextContent('Outcome：partial');
    expect(within(dialog).getByText(notification.title)).toBeVisible();
    fireEvent.click(within(dialog).getByRole('button', { name: /^Delete$/ }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('status')).toHaveTextContent('deleted');
  });

  it('recovers after signing in again when a publication first detects session expiry', async () => {
    let lists = 0;
    vi.stubGlobal('fetch', async (_path: string, options?: RequestInit) => {
      if (options?.method === 'POST') return Response.json(notificationErrorCodec.encode({ code: 'UNAUTHENTICATED' }), { status: 401 });
      lists++;
      return list();
    });
    const view = mount();
    fireEvent.click(await screen.findByRole('button', { name: 'New notification' }));
    fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'My update' } });
    fireEvent.click(screen.getByRole('button', { name: 'Publish notification' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('sign in again');
    expect(screen.queryByRole('button', { name: 'Publish notification' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeVisible();

    auth.sessionKey = 'admin-second-session';
    view.rerender(<Management />);
    expect(await screen.findByRole('button', { name: 'New notification' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(lists).toBe(2);
  });

  it('returns to the previous page when its final notification is deleted', async () => {
    let deleted = false;
    vi.stubGlobal('fetch', async (path: string, options?: RequestInit) => {
      if (options?.method === 'DELETE') { deleted = true; return Response.json(deleteNotificationResultCodec.encode({ id })); }
      if (path.endsWith('?page=0')) return list([], !deleted);
      if (path.endsWith('?page=1')) return list();
      return Response.json(adminNotificationCodec.encode(notification));
    });
    mount();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next page' })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    fireEvent.click(await screen.findByRole('button', { name: `Delete: ${notification.title}` }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /^Delete$/ }));
    await waitFor(() => expect(screen.getByText('Page 1')).toBeVisible());
    expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled();
  });
});
