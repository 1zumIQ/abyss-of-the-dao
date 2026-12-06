/** @vitest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminAnnouncementPageCodec, adminMessageListCodec, notificationErrorCodec } from '@daoyuan/notifications/contracts';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';

import { WorkshopNotificationAdministration } from './WorkshopNotificationAdministration';

// The administration and notification catalogs are private to their packages; only the shell's is exported.
const shell = (key: keyof typeof workshopShellMessages.en, parameters?: MessageParameters) => (
  translate(workshopShellMessages, 'en', key, parameters)
);

const auth = vi.hoisted(() => ({ snapshot: { status: 'authenticated', session: { sessionKey: 'admin-session' } as { sessionKey: string } | null } }));
vi.mock('@daoyuan/workshop-client/shell/useWorkshopBrowserAuth', () => ({ useWorkshopBrowserAuth: () => auth }));
vi.mock('@daoyuan/workshop-client/shell/LoginAction', () => ({
  LoginAction: ({ returnTo }: Readonly<{ returnTo: string }>) => <a href={returnTo}>Sign in</a>,
}));
const router = vi.hoisted(() => ({ push: () => undefined, refresh: () => undefined }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  auth.snapshot = { status: 'authenticated', session: { sessionKey: 'admin-session' } };
});

describe('Workshop notification administration', () => {
  it('asks a signed-out reader to sign in inside the administration frame, returning to this page', () => {
    auth.snapshot = { status: 'unauthenticated', session: null };
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    render(<NuqsTestingAdapter><WorkshopDataProvider scopeKey="anonymous"><WorkshopNotificationAdministration accessFailure="loginRequired" /></WorkshopDataProvider></NuqsTestingAdapter>);

    expect(screen.getByRole('navigation', { name: 'Administration navigation' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 1, name: 'Notifications' })).toBeVisible();
    expect(screen.getByRole('heading', { level: 2, name: shell('failurestate.signInToManageTheWorkshop') })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/workshop/admin/notifications');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('says a list couldn’t load in the frame, with diagnostics for support and a retry', async () => {
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    let requests = 0;
    vi.stubGlobal('fetch', async () => (++requests === 1
      ? Response.json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), { status: 503, headers: { 'X-Workshop-Failure-Id': failureId } })
      : Response.json(adminAnnouncementPageCodec.encode({ items: [], total: 0, next: null, now: 1, tabs: { announcements: 0, personal: 0, senders: 0, pausedSenders: 0 } }))));
    render(<NuqsTestingAdapter hasMemory><WorkshopDataProvider scopeKey="admin-session"><WorkshopNotificationAdministration /></WorkshopDataProvider></NuqsTestingAdapter>);

    const state = await screen.findByRole('alert');
    expect(state).toHaveTextContent(shell('failurestate.couldNotLoad', { page: '' }).trim());
    expect(state).toHaveTextContent(failureId.slice(0, 8));
    expect(screen.getByRole('heading', { level: 1, name: 'Notifications' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: shell('failurestate.tryAgain') }));
    expect(await screen.findByRole('button', { name: 'New announcement' })).toBeVisible();
    expect(requests).toBe(2);
  });

  it('reads the Workshop administration API inside the administration frame, with its action in the page head', async () => {
    const requests: string[] = [];
    vi.stubGlobal('fetch', async (path: string) => {
      requests.push(path);
      return requests.length === 1
        ? Response.json(adminAnnouncementPageCodec.encode({ items: [], total: 0, next: null, now: 1, tabs: { announcements: 0, personal: 0, senders: 0, pausedSenders: 0 } }))
        : Response.json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), { status: 503 });
    });
    render(<NuqsTestingAdapter hasMemory><WorkshopDataProvider scopeKey="admin-session"><WorkshopNotificationAdministration /></WorkshopDataProvider></NuqsTestingAdapter>);

    expect(await screen.findByRole('navigation', { name: 'Administration navigation' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'New announcement' })).toBeVisible();
    expect(requests).toEqual(['/workshop/api/admin/notifications']);
    fireEvent.click(screen.getByRole('button', { name: 'Voting open' }));
    // A failed refresh keeps the list under the administration pages' note.
    expect(await screen.findByText(/Refreshing failed, so changes are paused until it works/u)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();
    expect(requests.at(-1)).toBe('/workshop/api/admin/notifications?polls=open');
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
