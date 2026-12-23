import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { getAuthMessage, type AuthMessageKey } from '@daoyuan/auth/browser';
import {
  AUTH_POPUP_MESSAGE_TYPE,
  AUTH_SESSION_STORAGE_RESULT_KEY,
  discordAuthStartRequestCodec,
  encodeAuthResultMessage,
} from '@daoyuan/auth/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EffectRunnerProvider } from '@daoyuan/effect-kit/react';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { AuthProvider, useAuth, type AuthDialogsRenderProps } from './AuthProvider';

function SessionControls() {
  const { openSettings, requireSession } = useAuth();
  return (
    <>
      <button type="button" onClick={openSettings}>Open settings</button>
      <button type="button" onClick={() => { void requireSession(); }}>Refresh session</button>
    </>
  );
}

const authMessage = (key: AuthMessageKey) => getAuthMessage(key, 'en');

/**
 * The account surface a delivery mounts through `Dialogs`, reduced to what the
 * provider's settings state decides: loading, the signed-in account, the login
 * action with its pending state, and the error. Consent gating and dialog
 * chrome belong to the delivery's own dialog.
 */
function Settings({ settings }: AuthDialogsRenderProps) {
  if (!settings?.open) return null;
  const loading = settings.status === 'loading' || settings.status === 'unknown';
  return (
    <section aria-label="Account settings">
      <button type="button" onClick={() => settings.onOpenChange(false)}>Close settings</button>
      {loading ? <p role="status">Loading account</p> : settings.session ? (
        <>
          <p>{settings.session.profile.displayName}</p>
          <button type="button" onClick={settings.onLogout}>Sign out</button>
        </>
      ) : (
        <button type="button" disabled={settings.loginPending} onClick={settings.onLogin}>Sign in</button>
      )}
      {settings.error ? <p role="alert">{settings.error}</p> : null}
    </section>
  );
}

function sessionResponse() {
  return Response.json({
    schemaVersion: 2,
    data: {
      authenticated: true,
      profile: { username: 'fixture', displayName: 'Recovered Account', avatarUrl: null },
      sessionKey: 'a'.repeat(24),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    },
  });
}

describe('restored Wiki account confirmation', () => {
  let reads: Array<(response: Response) => void>;
  /** The facade's deadlines run on this virtual clock. */
  let test: TestRunner;

  beforeEach(() => {
    test = makeTestRunner();
    reads = [];
    sessionStorage.setItem(AUTH_SESSION_STORAGE_RESULT_KEY, JSON.stringify(encodeAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE,
      requestId: 'r'.repeat(32),
      ok: true,
      surface: 'settings',
    })));
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      if (String(input) !== '/api/auth/session') throw new Error(`Unexpected request: ${String(input)}`);
      return new Promise<Response>((resolve) => reads.push(resolve));
    }));
  });

  afterEach(async () => {
    cleanup();
    await test.dispose();
    sessionStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function renderAuth() {
    return render(
      <EffectRunnerProvider runner={test.runner}>
        <LocaleProvider initialLocale="en">
          <AuthProvider Dialogs={Settings}><SessionControls /></AuthProvider>
        </LocaleProvider>
      </EffectRunnerProvider>,
    );
  }

  it('offers a new login after confirmation times out even while another session read hangs', async () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
    renderAuth();
    await act(async () => { await test.advance(0); });
    await act(async () => { await test.advance(10_000); });

    expect(screen.getByText(authMessage('sessionTimeout'))).toBeVisible();
    expect(reads).toHaveLength(2);
    const login = screen.getByRole('button', { name: 'Sign in' });
    expect(login).toBeVisible();
    expect(login).toBeEnabled();
    fireEvent.click(login);
    expect(submit).toHaveBeenCalledOnce();
    expect(reads).toHaveLength(2);
    expect(login).toBeVisible();
    expect(login).toBeDisabled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    await act(async () => { await test.advance(0); });

    await act(async () => {
      for (const resolve of reads) resolve(sessionResponse());
      await test.advance(0);
    });
    expect(screen.queryByText('Recovered Account')).not.toBeInTheDocument();
  });

  it('keeps timeout recovery visible after settings are closed and reopened', async () => {
    renderAuth();
    await act(async () => { await test.advance(0); });
    await act(async () => { await test.advance(10_000); });
    fireEvent.click(screen.getByRole('button', { name: 'Close settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));

    expect(screen.getByText(authMessage('sessionTimeout'))).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    expect(reads).toHaveLength(2);
  });

  it.each([
    { outcome: 'failed', messageKey: 'signInFailed' },
    { outcome: 'cancelled', messageKey: 'cancelled' },
  ] as const)(
    'does not start a passive read after the retry is $outcome', async ({ outcome, messageKey }) => {
      let requestId: string | undefined;
      vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
        const encoded = new FormData(this).get('request');
        if (typeof encoded === 'string') {
          const decoded: unknown = JSON.parse(encoded);
          requestId = discordAuthStartRequestCodec.decode(decoded).data?.requestId;
        }
      });
      renderAuth();
      await act(async () => { await test.advance(0); });
      await act(async () => { await test.advance(10_000); });
      fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
      expect(requestId).toBeDefined();
      expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();

      const popup = { window: null as unknown, postMessage: vi.fn(), close: vi.fn() };
      popup.window = popup;
      const message = new MessageEvent('message', {
        data: encodeAuthResultMessage({
          type: AUTH_POPUP_MESSAGE_TYPE, requestId, ok: false, surface: 'settings', error: outcome,
        }),
        origin: window.location.origin,
      });
      Object.defineProperty(message, 'source', { value: popup });
      await act(async () => {
        window.dispatchEvent(message);
        await test.advance(0);
      });

      expect(screen.getByText(authMessage(messageKey))).toBeVisible();
      expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
      expect(reads).toHaveLength(2);
    },
  );

  it('does not repeat a passive session read after it reports a service failure', async () => {
    sessionStorage.removeItem(AUTH_SESSION_STORAGE_RESULT_KEY);
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(Response.json({
      schemaVersion: 2, data: { authenticated: false, reason: 'cookie-missing' },
    })).mockImplementation(async () => new Response(null, { status: 503 }));
    renderAuth();
    await act(async () => { await test.advance(0); });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));
      await test.advance(0);
    });
    for (let retry = 0; retry < 3; retry += 1) {
      await act(async () => { await test.advance(await test.nextWakeUp()); });
    }

    expect(screen.getByText(authMessage('serviceUnavailable'))).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    const requests = fetchMock.mock.calls.length;
    await act(async () => { await test.advance('1 minute'); });
    expect(fetchMock).toHaveBeenCalledTimes(requests);
  });

  it('shows an independently recovered session after a confirmation timeout', async () => {
    renderAuth();
    await act(async () => { await test.advance(0); });
    await act(async () => { await test.advance(10_000); });
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Close settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh session' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));
    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Sign in' })).not.toBeInTheDocument();

    await act(async () => {
      reads.at(-1)?.(sessionResponse());
      await test.advance(0);
    });
    expect(screen.getByText('Recovered Account')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
    expect(screen.queryByText(authMessage('sessionTimeout'))).not.toBeInTheDocument();
  });

  it('leaves nothing rejected when the provider goes away during a sign-out', async () => {
    renderAuth();
    await act(async () => { await test.advance(0); });
    await act(async () => {
      for (const resolve of reads) resolve(sessionResponse());
      await test.advance(0);
    });
    const requests = vi.mocked(fetch).mockImplementation(() => new Promise<Response>(() => {}));
    requests.mockClear();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
      await test.advance(0);
    });
    expect(requests).toHaveBeenCalled();

    // Disposal interrupts the sign-out. Vitest fails the run on an unhandled rejection.
    cleanup();
    await test.dispose();
  });
});
