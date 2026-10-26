/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {
  AUTH_POPUP_MESSAGE_TYPE,
  DAOYUAN_WIKI_LEGAL_VERSION,
  decodeDiscordAuthStartRequest,
  decodeEmbedCookieProbeRequest,
  decodeExternalAuthAttemptCreateRequest,
  decodeExternalAuthAttemptResultRequest,
  encodeAuthResultMessage,
  encodeEmbedCookieProbeResponse,
  encodeExternalAuthAttemptCreateResponse,
  encodeExternalAuthAttemptResultResponse,
  type ExternalAuthAttemptCreateRequest,
} from '@daoyuan/auth/contracts';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
  type MockedFunction,
} from 'vitest';

import { WorkshopAccountSettingsDialog } from './WorkshopAccountSettingsDialog';
import { LoginAction } from './LoginAction';
import { WorkshopBrowserAuthProvider, useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(),
}));

type WorkshopRouter = Pick<ReturnType<typeof useRouter>, 'refresh'>;
const mockUseRouter = useRouter as unknown as MockedFunction<() => WorkshopRouter>;
const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');

function authenticatedSessionResponse(): Response {
  return Response.json({
    schemaVersion: 2,
    data: {
      authenticated: true,
      profile: {
        username: 'dao_user',
        displayName: '道友',
        avatarUrl: null,
      },
      sessionKey: 's'.repeat(24),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    },
  });
}

function unauthenticatedSessionResponse(): Response {
  return Response.json({
    schemaVersion: 2,
    data: { authenticated: false, reason: 'cookie-missing' },
  });
}

function availableCookieProbe(init?: RequestInit): Response {
  const request = decodeEmbedCookieProbeRequest(JSON.parse(String(init?.body)));
  return Response.json(encodeEmbedCookieProbeResponse(request?.operation === 'issue'
    ? { operation: 'issued', challenge: 'c'.repeat(43) }
    : { operation: 'confirmed', cookieRoundTrip: 'available' }));
}

function captureSubmittedStarts() {
  const requests: Array<NonNullable<ReturnType<typeof decodeDiscordAuthStartRequest>>> = [];
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    expect(this.method).toBe('post');
    expect(new URL(this.action).pathname).toBe('/api/auth/discord/start');
    expect(this.target).toBe('_blank');
    const value = new FormData(this).get('request');
    const request = decodeDiscordAuthStartRequest(JSON.parse(String(value)));
    if (!request) throw new Error('Expected a current Discord start form');
    requests.push(request);
  });
  return requests;
}

function cookieRelayFixture() {
  const forms = captureSubmittedStarts();
  const navigations: URL[] = [];
  const attempts: Array<ExternalAuthAttemptCreateRequest & { attemptId: string }> = [];
  let authenticated = false;
  let completeResult: (() => void) | undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    navigations.push(new URL(this.href));
  });
  const fetchMock = vi.fn(async (input, init) => {
    if (String(input) === '/api/auth/embed/cookie-probe') return availableCookieProbe(init);
    if (String(input) === '/api/auth/session') {
      return authenticated ? authenticatedSessionResponse() : unauthenticatedSessionResponse();
    }
    if (String(input) === '/api/auth/embed/external/attempt') {
      const request = decodeExternalAuthAttemptCreateRequest(JSON.parse(String(init?.body)));
      if (!request) throw new Error('Expected a current external attempt request');
      const attemptId = String(attempts.length + 1).padStart(32, 'a');
      attempts.push({ ...request, attemptId });
      const query = new URLSearchParams({ surface: 'embed', mode: 'external', returnTo: request.returnTo, attemptId });
      return Response.json(encodeExternalAuthAttemptCreateResponse({
        attemptId, pollSecret: 'p'.repeat(43),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        startUrl: `${window.location.origin}/api/auth/discord/start?${query}`,
      }));
    }
    if (String(input) === '/api/auth/embed/external/attempt/result') {
      const request = decodeExternalAuthAttemptResultRequest(JSON.parse(String(init?.body)));
      if (!request || request.pollSecret !== 'p'.repeat(43)
        || !attempts.some((attempt) => attempt.attemptId === request.attemptId)) {
        throw new Error('Expected a bound external result request');
      }
      return new Promise<Response>((resolve) => {
        completeResult = () => {
          authenticated = true;
          resolve(Response.json(encodeExternalAuthAttemptResultResponse({ status: 'succeeded' })));
        };
      });
    }
    throw new Error(`Unexpected request ${String(input)} ${String(init?.method)}`);
  });
  vi.stubGlobal('fetch', fetchMock);
  return {
    forms, navigations, attempts, fetchMock,
    complete: async () => {
      await waitFor(() => expect(completeResult).toBeDefined());
      await act(async () => { completeResult?.(); });
    },
  };
}

async function acceptAndLogin() {
  await act(async () => {
    fireEvent.click(screen.getByRole('checkbox', { name: /I have read and agree to/u }));
    fireEvent.click(screen.getByRole('button', { name: "Sign in with Discord" }));
  });
}

function SettingsHost() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open settings</button>
      <WorkshopAccountSettingsDialog reportingAvailable={false} open={open} onOpenChange={setOpen} returnTo="/workshop" />
    </>
  );
}

function SharedLoginSurfaces({ inlineVisible }: { inlineVisible: boolean }) {
  const auth = useWorkshopBrowserAuth();
  return (
    <>
      <button type="button" onClick={() => auth.openSettings('/workshop')}>Open account</button>
      {inlineVisible ? <LoginAction returnTo="/workshop" /> : null}
      {auth.dialog ? (
        <WorkshopAccountSettingsDialog reportingAvailable={false}
          open
          onOpenChange={(open) => { if (!open) auth.closeDialog(); }}
          returnTo={auth.dialog.returnTo}
        />
      ) : null}
    </>
  );
}

describe('Workshop login surfaces', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (originalParentDescriptor) Object.defineProperty(window, 'parent', originalParentDescriptor);
    Reflect.deleteProperty(document, 'requestStorageAccess');
    Reflect.deleteProperty(document, 'hasStorageAccess');
  });

  it('keeps the Workshop document alive and refreshes data after authoritative session confirmation', async () => {
    const refresh = vi.fn();
    mockUseRouter.mockReturnValue({ refresh });
    const requests = captureSubmittedStarts();
    let authorized = false;
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (String(input) === '/api/auth/session') {
        return authorized ? authenticatedSessionResponse() : unauthenticatedSessionResponse();
      }
      throw new Error(`Unexpected request ${String(input)} ${String(init?.method)}`);
    }));
    await act(async () => {
      render(
        <WorkshopBrowserAuthProvider>
          <LoginAction returnTo="/workshop/admin/packages?status=active#current" />
        </WorkshopBrowserAuthProvider>,
      );
    });
    expect(screen.getByRole('button', { name: "Sign in with Discord" })).toBeDisabled();
    expect(requests).toHaveLength(0);
    expect(screen.getByRole('link', { name: "Terms and notices" }))
      .toHaveAttribute('href', '/legal/disclaimer');
    await acceptAndLogin();

    expect(requests).toEqual([expect.objectContaining({
      surface: 'prompt',
      mode: 'popup',
      returnTo: '/workshop/admin/packages?status=active#current',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    })]);
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    authorized = true;
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        data: encodeAuthResultMessage({
          type: AUTH_POPUP_MESSAGE_TYPE,
          ok: true,
          surface: 'prompt',
          requestId: requests[0]!.requestId,
        }),
        origin: window.location.origin,
        source: (() => {
          const source = { window: undefined as unknown, postMessage: vi.fn(), close: vi.fn() };
          source.window = source;
          return source as unknown as Window;
        })(),
      }));
    });
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByRole('button', { name: "Sign in with Discord" })).toBeDisabled();
  });

  it('cancels inline login, rejects a late callback, and requires fresh consent for another attempt', async () => {
    const refresh = vi.fn();
    const retry = vi.fn();
    mockUseRouter.mockReturnValue({ refresh });
    const requests = captureSubmittedStarts();
    let authorized = false;
    const fetchMock = vi.fn(async (input) => {
      if (String(input) === '/api/auth/session') {
        return authorized ? authenticatedSessionResponse() : unauthenticatedSessionResponse();
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    vi.stubGlobal('fetch', fetchMock);
    await act(async () => {
      render(
        <WorkshopBrowserAuthProvider>
          <LoginAction
            returnTo="/workshop"
            secondaryAction={<button type="button" onClick={retry}>Reload data</button>}
          />
        </WorkshopBrowserAuthProvider>,
      );
    });
    expect(screen.getByRole('button', { name: 'Reload data' })).toBeEnabled();
    await acceptAndLogin();
    expect(screen.queryByRole('button', { name: 'Reload data' })).not.toBeInTheDocument();
    const previousRequestId = requests[0]!.requestId;
    fireEvent.click(screen.getByRole('button', { name: "Cancel sign-in" }));
    fireEvent.click(screen.getByRole('button', { name: 'Reload data' }));
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByRole('button', { name: "Sign in with Discord" })).toBeDisabled();
    expect(screen.queryByRole('button', { name: "Cancel sign-in" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Authorization complete; continue" })).not.toBeInTheDocument();

    const readsAfterCancel = fetchMock.mock.calls.length;
    authorized = true;
    const popup = { window: undefined as unknown, postMessage: vi.fn(), close: vi.fn() };
    popup.window = popup;
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        data: encodeAuthResultMessage({
          type: AUTH_POPUP_MESSAGE_TYPE,
          ok: true,
          surface: 'prompt',
          requestId: previousRequestId,
        }),
        origin: window.location.origin,
        source: popup as unknown as Window,
      }));
    });
    expect(fetchMock).toHaveBeenCalledTimes(readsAfterCancel);
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: "Sign in with Discord" })).toBeDisabled();
    authorized = false;
    await acceptAndLogin();
    expect(requests).toHaveLength(2);
    expect(requests[1]!.requestId).not.toBe(previousRequestId);
  });

  it('allows inline cancellation while storage access is pending without submitting when it later resolves', async () => {
    Object.defineProperty(window, 'parent', { configurable: true, value: {} });
    mockUseRouter.mockReturnValue({ refresh: vi.fn() });
    const requests = captureSubmittedStarts();
    let resolveStorageAccess: (() => void) | undefined;
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: vi.fn(() => new Promise<void>((resolve) => { resolveStorageAccess = resolve; })),
    });
    vi.stubGlobal('fetch', vi.fn(async (input) => {
      if (String(input) === '/api/auth/session') return unauthenticatedSessionResponse();
      throw new Error(`Unexpected request ${String(input)}`);
    }));
    await act(async () => {
      render(
        <WorkshopBrowserAuthProvider>
          <LoginAction returnTo="/workshop" />
        </WorkshopBrowserAuthProvider>,
      );
    });
    await acceptAndLogin();
    expect(screen.getByRole('button', { name: "Connecting to Discord" })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: "Cancel sign-in" }));
    await act(async () => { resolveStorageAccess?.(); });
    expect(requests).toHaveLength(0);
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByRole('button', { name: "Sign in with Discord" })).toBeDisabled();
    expect(screen.queryByRole('button', { name: "Cancel sign-in" })).not.toBeInTheDocument();
  });

  it.each(['inline', 'settings'] as const)(
    'continues the same consented iframe attempt from the %s surface after denial and confirms the relayed session',
    async (surface) => {
      Object.defineProperty(window, 'parent', { configurable: true, value: {} });
      const refresh = vi.fn();
      mockUseRouter.mockReturnValue({ refresh });
      const relay = cookieRelayFixture();
      const requestStorageAccess = vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
      Object.defineProperty(document, 'requestStorageAccess', {
        configurable: true,
        value: requestStorageAccess,
      });
      await act(async () => {
        render(
          <WorkshopBrowserAuthProvider>
            {surface === 'inline'
              ? <LoginAction returnTo="/workshop" />
              : <WorkshopAccountSettingsDialog reportingAvailable={false} open onOpenChange={() => undefined} returnTo="/workshop" />}
          </WorkshopBrowserAuthProvider>,
        );
      });
      expect(screen.getByRole('button', { name: "Sign in with Discord" })).toBeDisabled();
      await acceptAndLogin();
      expect(relay.forms).toHaveLength(0);
      expect(relay.navigations).toHaveLength(0);
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
      await act(async () => {
        fireEvent.click(await screen.findByRole('button', { name: "Continue Discord sign-in" }));
      });
      expect(relay.navigations).toHaveLength(1);
      expect(relay.navigations[0]?.pathname).toBe('/api/auth/discord/start');
      expect(relay.navigations[0]?.searchParams.get('attemptId')).toBe(relay.attempts[0]?.attemptId);
      expect(relay.attempts).toEqual([expect.objectContaining({
        returnTo: '/workshop', legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      })]);
      expect(requestStorageAccess).toHaveBeenCalledTimes(1);
      expect(refresh).not.toHaveBeenCalled();

      expect(screen.queryByRole('button', { name: "Authorization complete; continue" })).not.toBeInTheDocument();
      await relay.complete();
      expect(requestStorageAccess).toHaveBeenCalledTimes(1);
      expect(relay.forms).toHaveLength(0);
      expect(relay.navigations).toHaveLength(1);
      if (surface === 'inline') await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      else expect(await screen.findByText('道友')).toBeInTheDocument();
      expect(relay.fetchMock).toHaveBeenLastCalledWith('/api/auth/session', expect.objectContaining({
        credentials: 'include', cache: 'no-store',
      }));
    },
  );
  it('cancels a settings continuation on close and requires fresh consent when reopened', async () => {
    Object.defineProperty(window, 'parent', { configurable: true, value: {} });
    const relay = cookieRelayFixture();
    const requestStorageAccess = vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    await act(async () => {
      render(<WorkshopBrowserAuthProvider><SettingsHost /></WorkshopBrowserAuthProvider>);
    });
    await acceptAndLogin();
    expect(await screen.findByRole('button', { name: "Continue Discord sign-in" })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: "Close" }));
    expect(screen.queryByRole('button', { name: "Continue Discord sign-in" })).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));
    });
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByRole('button', { name: "Sign in with Discord" })).toBeDisabled();
    expect(relay.forms).toHaveLength(0);
    expect(relay.navigations).toHaveLength(0);
    await acceptAndLogin();
    expect(requestStorageAccess).toHaveBeenCalledTimes(2);
    expect(relay.attempts).toHaveLength(2);
    expect(relay.attempts[1]?.attemptId).not.toBe(relay.attempts[0]?.attemptId);
  });

  it.each([false, true])('keeps a settings attempt alive when the inline surface unmounts (started earlier: %s)', async (startInline) => {
    Object.defineProperty(window, 'parent', { configurable: true, value: {} });
    mockUseRouter.mockReturnValue({ refresh: vi.fn() });
    const relay = cookieRelayFixture();
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')),
    });
    const view = render(
      <WorkshopBrowserAuthProvider><SharedLoginSurfaces inlineVisible /></WorkshopBrowserAuthProvider>,
    );
    if (startInline) await acceptAndLogin();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Open account' }));
    });
    expect(screen.getByRole('button', { name: "Sign in with Discord" })).toBeDisabled();
    await acceptAndLogin();
    expect(await screen.findByRole('button', { name: "Continue Discord sign-in" })).toBeEnabled();
    view.rerender(
      <WorkshopBrowserAuthProvider><SharedLoginSurfaces inlineVisible={false} /></WorkshopBrowserAuthProvider>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: "Continue Discord sign-in" }));
    });
    expect(relay.forms).toHaveLength(0);
    expect(relay.navigations).toHaveLength(1);
    expect(screen.queryByRole('button', { name: "Authorization complete; continue" })).not.toBeInTheDocument();
    await relay.complete();
    expect(await screen.findByText('道友')).toBeInTheDocument();
  });

});
