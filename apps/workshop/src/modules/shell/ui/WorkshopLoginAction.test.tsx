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
  encodeAuthResultMessage,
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
    };
    const openMock = vi.fn().mockReturnValue(popup);
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(unauthenticatedSessionResponse())
      .mockResolvedValueOnce(authenticatedSessionResponse());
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
    fireEvent.click(screen.getByRole('checkbox', { name: '我已阅读并同意' }));
    expect(login).toBeEnabled();
    fireEvent.click(login);

    expect(openMock).toHaveBeenCalledTimes(1);
    const startUrl = new URL(String(openMock.mock.calls[0]?.[0]));
    expect(startUrl.searchParams.get('mode')).toBe('popup');
    expect(startUrl.searchParams.get('legalVersion')).toBe('2026-08-26');
    expect(startUrl.searchParams.get('returnTo'))
      .toBe('/workshop/admin/packages?status=active#current');
    expect(fetchMock).toHaveBeenCalledTimes(1);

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
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/session', expect.objectContaining({
      credentials: 'include',
      cache: 'no-store',
    }));
  });
});
