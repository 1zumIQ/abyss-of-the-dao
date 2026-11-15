/** @vitest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminAnnouncementPageCodec, adminMessageListCodec, notificationErrorCodec } from '@daoyuan/notifications/contracts';

import { WorkshopNotificationAdministration } from './WorkshopNotificationAdministration';

vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({ snapshot: { session: { sessionKey: 'admin-session' } } }),
}));
vi.mock('@daoyuan/workshop-client/shell/LoginAction', () => ({
  LoginAction: ({ returnTo }: Readonly<{ returnTo: string }>) => <a href={returnTo}>Sign in</a>,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

afterEach(() => vi.unstubAllGlobals());

describe('Workshop notification administration', () => {
  it('offers Workshop recovery links, sign-in and copyable diagnostics on denial', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<NuqsTestingAdapter><WorkshopNotificationAdministration accessFailure="loginRequired" /></NuqsTestingAdapter>);

    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/workshop/admin/notifications');
    expect(screen.getByRole('link', { name: 'Return to creation center' })).toHaveAttribute('href', '/workshop/dashboard');
    expect(screen.getByRole('link', { name: 'Return to public directory' })).toHaveAttribute('href', '/workshop');
    fireEvent.click(screen.getByText('Diagnostics'));
    expect(screen.getByText(/Error code.*UNAUTHENTICATED/u)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Copy diagnostics' })).toBeVisible();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('reads the Workshop administration API inside the administration frame, with its action in the page head', async () => {
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    const requests: string[] = [];
    vi.stubGlobal('fetch', async (path: string) => {
      requests.push(path);
      return requests.length === 1
        ? Response.json(adminAnnouncementPageCodec.encode({ items: [], total: 0, next: null, now: 1, tabs: { announcements: 0, personal: 0, senders: 0, pausedSenders: 0 } }))
        : Response.json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), { status: 503, headers: { 'X-Workshop-Failure-Id': failureId } });
    });
    render(<NuqsTestingAdapter hasMemory><WorkshopDataProvider scopeKey="admin-session"><WorkshopNotificationAdministration /></WorkshopDataProvider></NuqsTestingAdapter>);

    expect(await screen.findByRole('navigation', { name: 'Administration navigation' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'New announcement' })).toBeVisible();
    expect(requests).toEqual(['/workshop/api/admin/notifications']);
    fireEvent.click(screen.getByRole('button', { name: 'Voting open' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be refreshed');
    expect(requests.at(-1)).toBe('/workshop/api/admin/notifications?polls=open');
    fireEvent.click(screen.getByText('Diagnostics'));
    expect(screen.getByText(new RegExp(`Diagnostic ID: ${failureId}`, 'u'))).toHaveTextContent('Operation：list_announcements');
  });

  it('opens a personal message in the Workshop side drawer', async () => {
    const message = {
      id: '8ca6f7fc-fae0-4469-baf8-59b8fe076d60', title: 'Your work was approved', publishedAt: 1, recipientDiscordId: null,
      sender: null, batchId: null, read: null, recipient: null,
    };
    vi.stubGlobal('fetch', async (path: string) => (path.includes('/messages')
      ? Response.json(adminMessageListCodec.encode({ items: [message], total: 1, next: null, now: 2, tabs: { announcements: 0, personal: 1, senders: 0, pausedSenders: 0 }, senders: [] }))
      : Response.json(notificationErrorCodec.encode({ code: 'NOT_FOUND' }), { status: 404 })));
    render(<NuqsTestingAdapter hasMemory searchParams="?tab=personal"><WorkshopDataProvider scopeKey="admin-session"><WorkshopNotificationAdministration /></WorkshopDataProvider></NuqsTestingAdapter>);

    fireEvent.click(await screen.findByRole('button', { name: message.title }));
    const drawer = await screen.findByRole('dialog', { name: message.title });
    expect(drawer).toHaveTextContent('Personal notification');
    expect(screen.getByRole('button', { name: 'Close' })).toBeVisible();
  });
});
