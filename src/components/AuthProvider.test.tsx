import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApplauseStore } from '../applause/client-store';
import { InertApplauseStore } from '../applause/inert-client-store';
import { ApplauseButton } from './ApplauseButton';
import { ApplauseProvider } from './ApplauseProvider';
import { AuthProvider, useAuth } from './AuthProvider';

let pathname = '/v52';

jest.mock('next/navigation', () => ({
  usePathname: () => pathname,
}));

const AUTHENTICATED_SESSION = {
  authenticated: true,
  profile: {
    username: 'dao_user',
    displayName: '道友',
    avatarUrl: null,
  },
  sessionKey: 'test_auth_session_key_1234',
  expiresAt: '2026-08-12T08:00:00.000Z',
} as const;

function Probe() {
  const auth = useAuth();
  return (
    <div>
      <button type="button" onClick={auth.openSettings}>open settings</button>
      <button
        type="button"
        onClick={() => {
          void Promise.resolve(auth.requireApplauseSession()).then((allowed) => {
            document.body.dataset.authAllowed = String(allowed);
          });
        }}
      >
        require applause
      </button>
    </div>
  );
}

function renderProvider() {
  return render(
    <ApplauseProvider store={new InertApplauseStore()} enableLifecycle={false}>
      <AuthProvider><Probe /></AuthProvider>
    </ApplauseProvider>,
  );
}

describe('AuthProvider', () => {
  beforeEach(() => {
    pathname = '/v52';
    document.body.removeAttribute('data-auth-allowed');
    window.sessionStorage.clear();
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false }),
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: undefined,
    });
  });

  it('opens the Gallery settings container lazily and shows the frozen disclosure', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ authenticated: false }),
    );
    renderProvider();
    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));

    expect(await screen.findByRole('heading', { name: '设置' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '账户' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByRole('button', { name: /使用 Discord 登录/u })).toBeInTheDocument();
    expect(screen.getByText(/不会读取或保存你的服务器列表/u)).toBeInTheDocument();
    expect(screen.getByText('连接 Discord，查看你的点赞额度。')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/session', expect.objectContaining({
      cache: 'no-store',
      credentials: 'include',
    }));
  });

  it('checks auth only after an applause intent and opens the lightweight prompt', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ authenticated: false }),
    );
    renderProvider();
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    expect(await screen.findByRole('heading', { name: '登录后点赞' })).toBeInTheDocument();
    expect(screen.getByText(/刚才的点赞不会自动重放/u)).toBeInTheDocument();
    expect(document.body.dataset.authAllowed).toBe('false');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps an unauthenticated long-press intent out of the applause store', async () => {
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ authenticated: false }),
    );
    const storeFetch = jest.fn(() => new Promise<Response>(() => undefined));
    const store = new ApplauseStore({
      fetch: storeFetch as unknown as typeof fetch,
      wallNow: () => Date.parse('2026-07-10T12:00:00.000Z'),
      monoNow: () => 0,
      setTimeout: () => 1 as unknown as ReturnType<typeof setTimeout>,
      clearTimeout: () => undefined,
    });
    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <AuthProvider>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </AuthProvider>
      </ApplauseProvider>,
    );
    const button = screen.getByRole('button', { name: '为 林若悠 点赞' });

    fireEvent.pointerDown(button, {
      button: 0,
      isPrimary: true,
      pointerId: 1,
      pointerType: 'touch',
    });
    fireEvent.pointerUp(button, { pointerId: 1, pointerType: 'touch' });
    fireEvent.click(button);

    expect(await screen.findByRole('heading', { name: '登录后点赞' })).toBeInTheDocument();
    expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(0);
    expect(storeFetch).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('uses Storage Access on the embed click before reusing an authenticated session', async () => {
    pathname = '/embed/v52/characters/example';
    const requestStorageAccess = jest.fn(async () => undefined);
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') return Response.json(AUTHENTICATED_SESSION);
      if (String(input) === '/api/auth/embed/bootstrap') return new Response(null, { status: 204 });
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    await waitFor(() => expect(document.body.dataset.authAllowed).toBe('true'));
    expect(requestStorageAccess).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/auth/embed/bootstrap', expect.objectContaining({
        method: 'POST',
      }));
    });
    expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '设置' })).not.toBeInTheDocument();
  });
});
