/** @vitest-environment jsdom */
import { diagnosticsMessages, diagnosticsUploadMessages } from '@daoyuan/ui/messages';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adminAnnouncementPageCodec, adminMessageListCodec, notificationErrorCodec } from '@daoyuan/notifications/contracts';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload-availability';
import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';

import { WorkshopNotificationAdministration } from './WorkshopNotificationAdministration';

// The administration and notification catalogs are private to their packages; only the shell's is exported.
const shell = (key: keyof typeof workshopShellMessages.en, parameters?: MessageParameters) => (
  translate(workshopShellMessages, 'en', key, parameters)
);

const diagnosticsCopy = { summary: diagnosticsMessages.en.diagnostics, copy: diagnosticsMessages.en.copyDiagnostics, send: diagnosticsUploadMessages.en.sendAutomatically } as const;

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

  describe('a failed request’s diagnostics', () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    const announcement = { id: '8ca6f7fc-fae0-4469-baf8-59b8fe076d60', title: 'Community update', sender: null, pollCount: 0, closesAt: null, publishedAt: 1, edited: false };

    afterEach(() => {
      // Unmount first: the switch follows the stored preference.
      cleanup();
      writeErrorReportingPreference(false);
    });

    /** Opens the announcement to delete it; the server refuses the read, fails it, or it never arrives. */
    async function failOpening(available: boolean, read: 'refused' | 'failed' | 'unreachable' = 'refused') {
      vi.stubGlobal('fetch', async (path: string) => {
        if (path === '/workshop/api/admin/notifications') {
          return Response.json(adminAnnouncementPageCodec.encode({ items: [announcement], total: 1, next: null, now: 2, tabs: { announcements: 1, personal: 0, senders: 0, pausedSenders: 0 } }));
        }
        if (read === 'unreachable') throw new TypeError('Failed to fetch');
        return read === 'failed'
          ? Response.json(notificationErrorCodec.encode({ code: 'UNAVAILABLE' }), { status: 503, headers: { 'X-Workshop-Failure-Id': failureId } })
          : Response.json(notificationErrorCodec.encode({ code: 'NOT_FOUND' }), { status: 404, headers: { 'X-Workshop-Failure-Id': failureId } });
      });
      render(<DiagnosticsUploadAvailability available={available}>
        <NuqsTestingAdapter hasMemory><WorkshopDataProvider scopeKey="admin-session"><WorkshopNotificationAdministration /></WorkshopDataProvider></NuqsTestingAdapter>
      </DiagnosticsUploadAvailability>);
      fireEvent.pointerDown(await screen.findByRole('button', { name: `More for ${announcement.title}` }), { button: 0, ctrlKey: false });
      fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Delete' }));
      const summary = await screen.findByText(diagnosticsCopy.summary, { selector: 'summary' });
      fireEvent.click(summary);
      return summary.closest('details')!;
    }

    it('sends the failure under the server failure ID its copied report shows once diagnostics are on', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const diagnostics = await failOpening(true, 'failed');
      expect(diagnostics).toHaveTextContent(`Diagnostic ID: ${failureId}`);

      await act(async () => { fireEvent.click(within(diagnostics).getByRole('switch', { name: diagnosticsCopy.send })); });

      await waitFor(() => expect(reporter.reports).toHaveLength(1));
      expect(reporter.reports[0]?.failure).toMatchObject({ failureId, subsystem: 'administration', operation: 'notifications_get' });
    });

    it('keeps a refused request copy-only, even with diagnostics on', async () => {
      writeErrorReportingPreference(true);
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const diagnostics = await failOpening(true);

      expect(diagnostics).toHaveTextContent(`Diagnostic ID: ${failureId}`);
      expect(within(diagnostics).queryByRole('switch')).not.toBeInTheDocument();
      expect(reporter.reports).toEqual([]);
    });

    it('shows an unreachable request under the browser ID its automatic report carries', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      const diagnostics = await failOpening(true, 'unreachable');

      await waitFor(() => expect(reporter.reports).toHaveLength(1));
      const reported = reporter.reports[0]!.failure;
      expect(reported).toMatchObject({ subsystem: 'administration', operation: 'notifications_get' });
      expect(diagnostics).toHaveTextContent(`Diagnostic ID: ${reported.failureId}`);
    });

    it('shows an unreachable list under the browser ID its automatic report carries', async () => {
      const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
      setWorkshopClientRemoteReporter(reporter);
      vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
      render(<NuqsTestingAdapter hasMemory><WorkshopDataProvider scopeKey="admin-session"><WorkshopNotificationAdministration /></WorkshopDataProvider></NuqsTestingAdapter>);

      const state = await screen.findByRole('alert');
      await waitFor(() => expect(reporter.reports).toHaveLength(1));
      expect(state).toHaveTextContent(`Diagnostic ID: ${reporter.reports[0]!.failure.failureId}`);
    });

    it('offers only the copy when the deployment cannot send diagnostics', async () => {
      const diagnostics = await failOpening(false);

      expect(within(diagnostics).queryByRole('switch')).not.toBeInTheDocument();
      expect(within(diagnostics).getByRole('button', { name: diagnosticsCopy.copy })).toBeEnabled();
    });
  });
});
