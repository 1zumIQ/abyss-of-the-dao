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
  encodeAuthResultMessage,
  encodeDiscordAuthStartResponse,
} from '@daoyuan/auth/contracts';
import { useRouter } from 'next/navigation';
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
  type MockedFunction,
} from 'vitest';

import { WorkshopLoginAction } from './WorkshopLoginAction';
import { WorkshopBrowserAuthProvider } from './useWorkshopBrowserAuth';

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(),
}));

type WorkshopRouter = Pick<ReturnType<typeof useRouter>, 'refresh'>;

const mockUseRouter = useRouter as unknown as MockedFunction<() => WorkshopRouter>;

function authenticatedSessionResponse(): Response {
  return new Response(JSON.stringify({
    schemaVersion: 2,
    data: {
      authenticated: true,
      profile: {
        username: 'dao_user',
        displayName: '道友',
        avatarUrl: null,
      },
      sessionKey: 's'.repeat(24),
      expiresAt: '2026-08-14T00:00:00.000Z',
    },
  }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function unauthenticatedSessionResponse(): Response {
  return new Response(JSON.stringify({
    schemaVersion: 2,
    data: { authenticated: false, reason: 'cookie-missing' },
  }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('WorkshopLoginAction', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the Workshop document alive and refreshes data after authoritative session confirmation', async () => {
    const refresh = vi.fn();
    mockUseRouter.mockReturnValue({
      refresh,
    });
    const popup = {
      closed: false,
      close: vi.fn(),
      focus: vi.fn(),
      location: { replace: vi.fn() },
    };
    const openMock = vi.fn().mockReturnValue(popup);
    let sessionReads = 0;
    const authorizeUrl = 'https://discord.com/oauth2/authorize?client_id=workshop-test';
    const fetchMock = vi.fn().mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        sessionReads += 1;
        return sessionReads === 1
          ? unauthenticatedSessionResponse()
          : authenticatedSessionResponse();
      }
      if (url === '/api/auth/discord/start') {
        return Response.json(encodeDiscordAuthStartResponse({ authorizeUrl }), {
          status: 201,
        });
      }
      throw new Error(`Unexpected request ${url} ${String(init?.method)}`);
    });
    vi.stubGlobal('open', openMock);
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      render(
        <WorkshopBrowserAuthProvider>
          <WorkshopLoginAction
            className="c-button"
            returnTo="/workshop/admin/packages?status=active#current"
          />
        </WorkshopBrowserAuthProvider>,
      );
    });
    const login = screen.getByRole('button', { name: '使用 Discord 登录' });
    expect(login).toBeDisabled();
    expect(openMock).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: '《协议与声明》' }))
      .toHaveAttribute('href', '/legal/disclaimer');
    expect(screen.queryByRole('link', { name: '《道渊 WIKI 用户协议》' }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '《道渊WIKI 隐私政策》' }))
      .not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: '我已阅读并同意' }));
    expect(login).toBeEnabled();
    await act(async () => {
      fireEvent.click(login);
    });

    expect(openMock).toHaveBeenCalledTimes(1);
    expect(openMock).toHaveBeenCalledWith(
      '',
      'daoyuan-discord-oauth',
      expect.stringContaining('popup=yes'),
    );
    await waitFor(() => expect(popup.location.replace).toHaveBeenCalledWith(authorizeUrl));
    const startCall = fetchMock.mock.calls.find(([input]) => (
      String(input) === '/api/auth/discord/start'
    ));
    expect(startCall?.[1]).toEqual(expect.objectContaining({
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
    }));
    const startRequest = decodeDiscordAuthStartRequest(
      JSON.parse(String(startCall?.[1]?.body)),
    );
    expect(startRequest).toEqual(expect.objectContaining({
      surface: 'prompt',
      mode: 'popup',
      returnTo: '/workshop/admin/packages?status=active#current',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    }));

    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        data: encodeAuthResultMessage({
          type: AUTH_POPUP_MESSAGE_TYPE,
          ok: true,
          surface: 'prompt',
        }),
        origin: window.location.origin,
        source: popup as unknown as Window,
      }));
    });

    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(sessionReads).toBe(2);
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/session', expect.objectContaining({
      credentials: 'include',
      cache: 'no-store',
    }));
  });
});
