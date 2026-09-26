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
  EXTERNAL_AUTH_HOST_SOURCE,
  decodeDiscordAuthStartRequest,
  decodeEmbedCookieProbeRequest,
  encodeAuthResultMessage,
  encodeEmbedCookieProbeResponse,
  encodeExternalAuthHostCapability,
  workshopAuthRecoveryCodec,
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
import { WorkshopLoginAction } from './WorkshopLoginAction';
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

async function acceptAndLogin() {
  await act(async () => {
    fireEvent.click(screen.getByRole('checkbox', { name: '我已阅读并同意' }));
    fireEvent.click(screen.getByRole('button', { name: '使用 Discord 登录' }));
  });
}

function SettingsHost() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>打开设置</button>
      <WorkshopAccountSettingsDialog open={open} onOpenChange={setOpen} returnTo="/workshop" />
    </>
  );
}

function SharedLoginSurfaces({ inlineVisible }: { inlineVisible: boolean }) {
  const auth = useWorkshopBrowserAuth();
  return (
    <>
      <button type="button" onClick={() => auth.openSettings('/workshop')}>打开账户</button>
      {inlineVisible ? <WorkshopLoginAction returnTo="/workshop" /> : null}
      {auth.dialog ? (
        <WorkshopAccountSettingsDialog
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

  it.each([false, true])('offers the same authoring page after Cookie refusal (native recovery: %s)', async (nativeRecovery) => {
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const refresh = vi.fn();
    mockUseRouter.mockReturnValue({ refresh });
    const requests = captureSubmittedStarts();
    const returnTo = '/workshop/admin/packages?status=active#current';
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (String(input) === '/api/auth/session') return unauthenticatedSessionResponse();
      if (String(input) === '/api/auth/embed/cookie-probe') {
        const request = decodeEmbedCookieProbeRequest(JSON.parse(String(init?.body)));
        return Response.json(encodeEmbedCookieProbeResponse(request?.operation === 'issue'
          ? { operation: 'issued', challenge: 'c'.repeat(43) }
          : { operation: 'confirmed', cookieRoundTrip: 'unavailable' }));
      }
      throw new Error(`Unexpected request ${String(input)}`);
    }));
    await act(async () => {
      render(<WorkshopBrowserAuthProvider><WorkshopLoginAction returnTo={returnTo} /></WorkshopBrowserAuthProvider>);
    });
    act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        data: encodeExternalAuthHostCapability({
          source: EXTERNAL_AUTH_HOST_SOURCE,
          type: 'external-auth-capability',
          bridgeId: 'b'.repeat(32),
        }),
        source: parent,
        origin: 'tauri://localhost',
      }));
      if (nativeRecovery) window.dispatchEvent(new MessageEvent('message', {
        data: workshopAuthRecoveryCodec.encode({
          source: EXTERNAL_AUTH_HOST_SOURCE,
          type: 'workshop-recovery-capability',
          bridgeId: 'b'.repeat(32),
        }),
        source: parent,
        origin: 'tauri://localhost',
      }));
    });
    await acceptAndLogin();

    expect(await screen.findByRole('alert')).toHaveTextContent('无法保存 Workshop 登录状态');
    const recovery = await screen.findByRole('link', { name: '在浏览器中继续使用 Workshop' });
    expect(recovery).toHaveAttribute('href', returnTo);
    expect(recovery).toHaveAttribute('target', '_blank');
    expect(recovery).toHaveAttribute('rel', 'noopener noreferrer');
    expect(requests).toHaveLength(0);
    expect(refresh).not.toHaveBeenCalled();
    expect(fireEvent.click(recovery)).toBe(!nativeRecovery);
    if (nativeRecovery) {
      const [message, targetOrigin] = vi.mocked(parent.postMessage).mock.calls.at(-1)!;
      expect(workshopAuthRecoveryCodec.decode(message).data).toMatchObject({
        type: 'open-workshop',
        returnTo,
      });
      expect(targetOrigin).toBe('tauri://localhost');
    }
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
          <WorkshopLoginAction returnTo="/workshop/admin/packages?status=active#current" />
        </WorkshopBrowserAuthProvider>,
      );
    });
    expect(screen.getByRole('button', { name: '使用 Discord 登录' })).toBeDisabled();
    expect(requests).toHaveLength(0);
    expect(screen.getByRole('link', { name: '《协议与声明》' }))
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
    expect(screen.getByRole('button', { name: '使用 Discord 登录' })).toBeDisabled();
  });

  it('cancels inline login, rejects a late callback, and requires fresh consent for another attempt', async () => {
    const refresh = vi.fn();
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
          <WorkshopLoginAction returnTo="/workshop" />
        </WorkshopBrowserAuthProvider>,
      );
    });
    await acceptAndLogin();
    const previousRequestId = requests[0]!.requestId;
    fireEvent.click(screen.getByRole('button', { name: '取消登录' }));
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByRole('button', { name: '使用 Discord 登录' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: '取消登录' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '已完成授权，继续' })).not.toBeInTheDocument();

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
    expect(screen.getByRole('button', { name: '使用 Discord 登录' })).toBeDisabled();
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
          <WorkshopLoginAction returnTo="/workshop" />
        </WorkshopBrowserAuthProvider>,
      );
    });
    await acceptAndLogin();
    expect(screen.getByRole('button', { name: '正在连接 Discord' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '取消登录' }));
    await act(async () => { resolveStorageAccess?.(); });
    expect(requests).toHaveLength(0);
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByRole('button', { name: '使用 Discord 登录' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: '取消登录' })).not.toBeInTheDocument();
  });

  it.each(['inline', 'settings'] as const)(
    'continues the same consented iframe attempt from the %s surface after denial and confirms the session with a fresh click',
    async (surface) => {
      Object.defineProperty(window, 'parent', { configurable: true, value: {} });
      const refresh = vi.fn();
      mockUseRouter.mockReturnValue({ refresh });
      const requests = captureSubmittedStarts();
      let storageGranted = false;
      const requestStorageAccess = vi.fn()
        .mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
        .mockImplementation(async () => { storageGranted = true; });
      Object.defineProperty(document, 'requestStorageAccess', {
        configurable: true,
        value: requestStorageAccess,
      });
      const fetchMock = vi.fn(async (input, init) => {
        if (String(input) === '/api/auth/embed/cookie-probe') return availableCookieProbe(init);
        if (String(input) === '/api/auth/session') {
          return storageGranted ? authenticatedSessionResponse() : unauthenticatedSessionResponse();
        }
        if (String(input) === '/api/auth/embed/fallback' && init?.method === 'PUT') {
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected request ${String(input)} ${String(init?.method)}`);
      });
      vi.stubGlobal('fetch', fetchMock);
      await act(async () => {
        render(
          <WorkshopBrowserAuthProvider>
            {surface === 'inline'
              ? <WorkshopLoginAction returnTo="/workshop" />
              : <WorkshopAccountSettingsDialog open onOpenChange={() => undefined} returnTo="/workshop" />}
          </WorkshopBrowserAuthProvider>,
        );
      });
      expect(screen.getByRole('button', { name: '使用 Discord 登录' })).toBeDisabled();
      await acceptAndLogin();
      expect(requests).toHaveLength(0);
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
      await act(async () => {
        fireEvent.click(await screen.findByRole('button', { name: '继续 Discord 登录' }));
      });
      expect(requests).toHaveLength(1);
      expect(requests[0]?.legalVersion).toBe(DAOYUAN_WIKI_LEGAL_VERSION);
      expect(requestStorageAccess).toHaveBeenCalledTimes(1);
      expect(refresh).not.toHaveBeenCalled();

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: '已完成授权，继续' }));
      });
      expect(requestStorageAccess).toHaveBeenCalledTimes(2);
      expect(requests).toHaveLength(1);
      if (surface === 'inline') await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      else expect(await screen.findByText('道友')).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith('/api/auth/embed/fallback', expect.objectContaining({
        method: 'PUT',
      }));
    },
  );
  it('cancels a settings continuation on close and requires fresh consent when reopened', async () => {
    Object.defineProperty(window, 'parent', { configurable: true, value: {} });
    const requests = captureSubmittedStarts();
    const requestStorageAccess = vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (String(input) === '/api/auth/embed/cookie-probe') return availableCookieProbe(init);
      if (String(input) === '/api/auth/session') return unauthenticatedSessionResponse();
      throw new Error(`Unexpected request ${String(input)}`);
    }));
    await act(async () => {
      render(<WorkshopBrowserAuthProvider><SettingsHost /></WorkshopBrowserAuthProvider>);
    });
    await acceptAndLogin();
    expect(await screen.findByRole('button', { name: '继续 Discord 登录' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '关闭' }));
    expect(screen.queryByRole('button', { name: '继续 Discord 登录' })).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '打开设置' }));
    });
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByRole('button', { name: '使用 Discord 登录' })).toBeDisabled();
    expect(requests).toHaveLength(0);
    await acceptAndLogin();
    expect(requestStorageAccess).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])('keeps a settings attempt alive when the inline surface unmounts (started earlier: %s)', async (startInline) => {
    Object.defineProperty(window, 'parent', { configurable: true, value: {} });
    mockUseRouter.mockReturnValue({ refresh: vi.fn() });
    const requests = captureSubmittedStarts();
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')),
    });
    vi.stubGlobal('fetch', vi.fn(async (input, init) => {
      if (String(input) === '/api/auth/embed/cookie-probe') return availableCookieProbe(init);
      if (String(input) === '/api/auth/session') return unauthenticatedSessionResponse();
      throw new Error(`Unexpected request ${String(input)}`);
    }));
    const view = render(
      <WorkshopBrowserAuthProvider><SharedLoginSurfaces inlineVisible /></WorkshopBrowserAuthProvider>,
    );
    if (startInline) await acceptAndLogin();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '打开账户' }));
    });
    expect(screen.getByRole('button', { name: '使用 Discord 登录' })).toBeDisabled();
    await acceptAndLogin();
    expect(await screen.findByRole('button', { name: '继续 Discord 登录' })).toBeEnabled();
    view.rerender(
      <WorkshopBrowserAuthProvider><SharedLoginSurfaces inlineVisible={false} /></WorkshopBrowserAuthProvider>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '继续 Discord 登录' }));
    });
    expect(requests).toHaveLength(1);
    expect(screen.getByRole('button', { name: '已完成授权，继续' })).toBeEnabled();
  });

});
