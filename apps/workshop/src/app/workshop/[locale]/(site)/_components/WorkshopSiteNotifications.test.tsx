/** @vitest-environment jsdom */

import { installSynchronousAnimationFrame } from '@daoyuan/config/testing/install-synchronous-animation-frame';
import { encodeAuthSessionResponse, type AuthSessionResponse } from '@daoyuan/auth/contracts';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { NotificationBell } from '@daoyuan/notifications/ui/notification-center';
import { FakeNotificationServer, fakeReply, notificationDetailsFixture } from '@daoyuan/notifications/testing/fixtures';
import { ToastProvider } from '@daoyuan/ui/toast';
import { useWorkshopBrowserAuth, WorkshopBrowserAuthProvider } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopSiteNotifications } from './WorkshopSiteNotifications';


/** A signed-in session as the session endpoint answers it. */
const signedIn: AuthSessionResponse = {
  authenticated: true,
  profile: { username: 'dao_user', displayName: '道友', avatarUrl: null },
  sessionKey: 'workshop-session-key-a',
  expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
};

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let previousActEnvironment: boolean | undefined;
let server: FakeNotificationServer;

beforeEach(() => {
  localStorage.clear();
  server = new FakeNotificationServer().install();
  // The session endpoint answers beside the notification server's ticket endpoint.
  const notificationFetch = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(String(input), window.location.origin);
    return pathname === '/api/auth/session'
      ? Response.json(encodeAuthSessionResponse(signedIn))
      : notificationFetch(input, init);
  });
  // Socket frames reach the store on their own turn, as they do in a browser.
  previousActEnvironment = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
  // Base UI completes mount/exit transitions synchronously without real CSS animations.
  (globalThis as { BASE_UI_ANIMATIONS_DISABLED?: boolean }).BASE_UI_ANIMATIONS_DISABLED = true;
  installSynchronousAnimationFrame();
});

afterEach(() => {
  // Unmount first: the switch follows the stored preference.
  cleanup();
  writeErrorReportingPreference(false);
  delete (globalThis as { BASE_UI_ANIMATIONS_DISABLED?: boolean }).BASE_UI_ANIMATIONS_DISABLED;
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Shows when the Workshop session has loaded, so the center has an account to open. */
function SessionProbe() {
  const { snapshot } = useWorkshopBrowserAuth();
  return <output aria-label="Session">{snapshot.session === null ? 'signed out' : 'signed in'}</output>;
}

function deployReporting(available: boolean) {
  vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED', available ? 'true' : 'false');
  vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://public@sentry.example/42');
}

/** The signed-in Workshop's notification center, open on a notice whose detail read fails unexpectedly. */
async function openFailedDetail() {
  server.seed(notificationDetailsFixture({ title: 'Maintenance notice', polls: [], closesAt: null }));
  server.onRequest('detail', () => fakeReply.error('UNAVAILABLE'));
  // Workshop reports the unexpected failure locally before the center shows it.
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  render(
    <WorkshopBrowserAuthProvider>
      <ToastProvider>
        <WorkshopSiteNotifications>
          <SessionProbe />
          <NotificationBell />
        </WorkshopSiteNotifications>
      </ToastProvider>
    </WorkshopBrowserAuthProvider>,
  );
  await screen.findByText('signed in');
  fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^Maintenance notice/ }));
  const alert = await screen.findByRole('alert');
  expect(consoleError).toHaveBeenCalledWith(
    expect.stringContaining('observability.notifications_read_detail failed'),
    expect.objectContaining({ code: 'UNAVAILABLE' }),
  );
  return alert;
}

describe('Workshop notification center diagnostics', () => {
  it('offers to send a failure the center shows when the deployment can report', async () => {
    deployReporting(true);

    const alert = await openFailedDetail();

    expect(within(alert).getByRole('switch')).toBeTruthy();
  });

  it('offers only the copy when the deployment cannot report', async () => {
    deployReporting(false);

    const alert = await openFailedDetail();

    expect(within(alert).queryByRole('switch')).toBeNull();
  });
});
