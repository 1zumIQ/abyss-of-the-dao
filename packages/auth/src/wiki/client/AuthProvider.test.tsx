import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { AccountSettingsDialog } from '@daoyuan/ui/account-settings-dialog';
import {
  AUTH_POPUP_MESSAGE_TYPE,
  AUTH_SESSION_STORAGE_RESULT_KEY,
  DAOYUAN_WIKI_LEGAL_VERSION,
  decodeDiscordAuthStartRequest,
  encodeAuthResultMessage,
  getDaoyuanWikiLegalDocument,
} from '@daoyuan/auth/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

function Settings({ settings }: AuthDialogsRenderProps) {
  if (!settings) return null;
  return (
    <AccountSettingsDialog
      open={settings.open}
      onOpenChange={settings.onOpenChange}
      providerLabel="Discord"
      loading={settings.status === 'loading' || settings.status === 'unknown'}
      legalDocument={getDaoyuanWikiLegalDocument('en')}
      legalVersion={DAOYUAN_WIKI_LEGAL_VERSION}
      account={settings.session ? {
        identityKey: settings.session.sessionKey,
        avatarUrl: settings.session.profile.avatarUrl,
        avatarAlt: 'Discord avatar',
        displayName: settings.session.profile.displayName,
        secondaryLabel: `@${settings.session.profile.username}`,
      } : undefined}
      connected={settings.consumerAuthorizations.length > 0}
      disconnectedDescription="Sign in to continue."
      privacyDescription="Sign-in uses your Discord account."
      error={settings.error}
      loginPending={settings.loginPending}
      onLogin={settings.onLogin}
      onLogout={settings.onLogout}
    />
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

  beforeEach(() => {
    vi.useFakeTimers();
    reads = [];
    sessionStorage.setItem(AUTH_SESSION_STORAGE_RESULT_KEY, JSON.stringify({
      type: AUTH_POPUP_MESSAGE_TYPE,
      requestId: 'r'.repeat(32),
      ok: true,
      surface: 'settings',
    }));
    vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
      if (String(input) !== '/api/auth/session') throw new Error(`Unexpected request: ${String(input)}`);
      return new Promise<Response>((resolve) => reads.push(resolve));
    }));
  });

  afterEach(() => {
    cleanup();
    sessionStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function renderAuth() {
    return render(
      <LocaleProvider initialLocale="en">
        <AuthProvider Dialogs={Settings}><SessionControls /></AuthProvider>
      </LocaleProvider>,
    );
  }

  it('offers a new login after confirmation times out even while another session read hangs', async () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
    renderAuth();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });

    expect(screen.getByText('Sign-in could not be confirmed in time. Sign in again.')).toBeVisible();
    expect(reads).toHaveLength(2);
    const login = screen.getByRole('button', { name: 'Sign in with Discord' });
    expect(login).toBeVisible();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(login).toBeEnabled();
    fireEvent.click(login);
    expect(submit).toHaveBeenCalledOnce();
    expect(reads).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Connecting to Discord' })).toBeVisible();
    expect(screen.queryByText('Loading account information')).not.toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });

    await act(async () => {
      for (const resolve of reads) resolve(sessionResponse());
      await Promise.resolve();
    });
    expect(screen.queryByText('Recovered Account')).not.toBeInTheDocument();
  });

  it('keeps timeout recovery visible after settings are closed and reopened', async () => {
    renderAuth();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));

    expect(screen.getByText('Sign-in could not be confirmed in time. Sign in again.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign in with Discord' })).toBeVisible();
    expect(reads).toHaveLength(2);
  });

  it.each(['failed', 'cancelled'] as const)(
    'does not start a passive read after the retry is %s', async (outcome) => {
      let requestId: string | undefined;
      vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
        const encoded = new FormData(this).get('request');
        if (typeof encoded === 'string') {
          const decoded: unknown = JSON.parse(encoded);
          requestId = decodeDiscordAuthStartRequest(decoded)?.requestId;
        }
      });
      renderAuth();
      await act(async () => { await vi.advanceTimersByTimeAsync(0); });
      await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
      fireEvent.click(screen.getByRole('checkbox'));
      fireEvent.click(screen.getByRole('button', { name: 'Sign in with Discord' }));
      expect(requestId).toBeDefined();
      expect(screen.getByRole('button', { name: 'Connecting to Discord' })).toBeVisible();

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
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(screen.getByText(outcome === 'cancelled'
        ? 'Discord sign-in cancelled'
        : 'Sign-in could not be completed. Try signing in again later.')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Sign in with Discord' })).toBeVisible();
      expect(reads).toHaveLength(2);
    },
  );

  it('does not repeat a passive session read after it reports a service failure', async () => {
    sessionStorage.removeItem(AUTH_SESSION_STORAGE_RESULT_KEY);
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(Response.json({
      schemaVersion: 2, data: { authenticated: false, reason: 'cookie-missing' },
    })).mockResolvedValueOnce(new Response(null, { status: 503 }));
    renderAuth();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText('The sign-in service is temporarily unavailable. Try again later.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign in with Discord' })).toBeVisible();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows an independently recovered session after a confirmation timeout', async () => {
    renderAuth();
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(screen.getByRole('button', { name: 'Sign in with Discord' })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh session' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));
    expect(screen.getByText('Loading account information')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Sign in with Discord' })).not.toBeInTheDocument();

    await act(async () => {
      reads.at(-1)?.(sessionResponse());
      await Promise.resolve();
    });
    expect(screen.getByText('Recovered Account')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeVisible();
    expect(screen.queryByText('Sign-in could not be confirmed in time. Sign in again.')).not.toBeInTheDocument();
  });
});
