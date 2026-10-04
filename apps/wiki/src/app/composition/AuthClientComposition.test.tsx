import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  ApplauseProvider,
  useApplauseStore,
} from '@/modules/catalog/applause/client/ApplauseProvider';
import { APPLAUSE_AUTH_REQUIRED_EVENT } from '@/modules/catalog/applause/client/auth-events';
import { ApplauseStore } from '@/modules/catalog/applause/client/client-store';
import type { ApplauseStorePort } from '@/modules/catalog/applause/client/client-store-contract';
import { InertApplauseStore } from '@/modules/catalog/applause/client/inert-client-store';
import { claimApplauseLongPress } from '@/modules/catalog/applause/client/long-press-events';
import type { ApplauseQuotaSnapshot } from '@/modules/catalog/applause/client/quota';
import {
  APPLAUSE_QUOTA_POLICY, getApplausePeriodEndMs, getBeijingPeriods,
} from '@daoyuan/catalog/applause/domain';
import { ApplauseButton } from '@/modules/catalog/applause/ui';
import { useAuth } from '@/modules/auth/client';
import { ToastProvider } from '@/shared/ui';
import {
  AUTH_PENDING_REDIRECT_STORAGE_KEY,
  AUTH_RESULT_CHANNEL_NAME,
  AUTH_POPUP_MESSAGE_TYPE,
  AUTH_SESSION_STORAGE_RESULT_KEY,
  DAOYUAN_WIKI_LEGAL_VERSION,
  DPOP_GRANT_AUDIENCE,
  DPOP_GRANT_SCHEMA_VERSION,
  DPOP_GRANT_TYPE,
  LEGACY_AUTH_PENDING_REDIRECT_STORAGE_KEY,
  LEGACY_AUTH_POPUP_MESSAGE_TYPE,
  LEGACY_AUTH_SESSION_STORAGE_RESULT_KEY,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  decodeDiscordAuthStartRequest,
  decodeEmbedCookieProbeRequest,
  encodeAuthResultChannelMessage,
  encodeAuthSessionResponse,
  encodeAuthResultMessage,
  encodeDpopAttemptCreateResponse,
  encodeDpopAttemptResultResponse,
  encodeDpopTokenExchangeSuccess,
  encodeEmbedBootstrapRequest,
  encodeEmbedCookieProbeResponse,
  type BoundDpopAttemptEnvelope,
} from '@daoyuan/auth/contracts';
import {
  EXTERNAL_AUTH_HOST_SOURCE,
  decodeExternalAuthOpenRequest,
  encodeExternalAuthAttemptCreateResponse,
  encodeExternalAuthAttemptResultResponse,
  encodeExternalAuthHostCapability,
} from '@daoyuan/auth/contracts';
import { AuthClientComposition } from './AuthClientComposition';

let pathname = '/v52';
const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');
const originalIndexedDbDescriptor = Object.getOwnPropertyDescriptor(
  globalThis,
  'indexedDB',
);

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
    usePathname: () => pathname,
  });
});

const AUTHENTICATED_SESSION = {
  authenticated: true,
  profile: {
    username: 'dao_user',
    displayName: '道友',
    avatarUrl: null,
  },
  sessionKey: 'test_auth_session_key_1234',
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
} as const;

let submittedStarts: Array<NonNullable<ReturnType<typeof decodeDiscordAuthStartRequest>>> = [];

const REPLACEMENT_AUTHENTICATED_SESSION = {
  ...AUTHENTICATED_SESSION,
  profile: {
    ...AUTHENTICATED_SESSION.profile,
    username: 'replacement_user',
    displayName: '新道友',
  },
  sessionKey: 'replacement_auth_session_key_5678',
} as const;

function dpopGrant(jkt: string): string {
  const encoded = (value: unknown) => (
    Buffer.from(JSON.stringify(value), 'utf8').toString('base64url')
  );
  const issuedAt = Math.floor(Date.now() / 1_000);
  return [
    encoded({ alg: 'HS256', typ: DPOP_GRANT_TYPE }),
    encoded({
      schemaVersion: DPOP_GRANT_SCHEMA_VERSION,
      iss: 'daoyuan:development',
      aud: DPOP_GRANT_AUDIENCE,
      sub: 'a'.repeat(64),
      iat: issuedAt,
      exp: issuedAt + 30 * 24 * 60 * 60,
      consumerPolicyIds: [WIKI_APPLAUSE_CONSUMER_POLICY_ID],
      cnf: { jkt },
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    }),
    'signature',
  ].join('.');
}

function Probe() {
  const auth = useAuth();
  return (
    <div>
      <output data-testid="auth-status">{auth.status}</output>
      <output data-testid="auth-session-key">{auth.session?.sessionKey}</output>
      <button type="button" onClick={auth.openSettings}>open settings</button>
      <button
        type="button"
        onClick={() => {
          void Promise.resolve(auth.requireSession()).then((allowed) => {
            document.body.dataset.authAllowed = String(allowed);
          });
        }}
      >
        require applause
      </button>
      <button
        type="button"
        onClick={() => {
          void Promise.resolve(
            auth.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID),
          ).then((allowed) => {
            document.body.dataset.consumerAllowed = String(allowed);
          });
        }}
      >
        require applause consumer
      </button>
      <output data-testid="consumer-authorizations">
        {auth.consumerAuthorizations.length}
      </output>
    </div>
  );
}

function StoreCapture({ onStore }: { onStore: (store: ApplauseStorePort) => void }) {
  onStore(useApplauseStore());
  return null;
}

function quotaResponse(remaining: number): Response {
  const dateMs = Math.floor(Date.now() / 1000) * 1000;
  const date = new Date(dateMs);
  const dayId = getBeijingPeriods(date).day;
  const resetAtMs = getApplausePeriodEndMs('day', dayId);
  if (resetAtMs === null) throw new Error('Invalid quota test day');
  return new Response(null, {
    status: 204,
    headers: {
      Date: date.toUTCString(),
      RateLimit: `"${APPLAUSE_QUOTA_POLICY}";r=${remaining};t=${Math.max(1, Math.ceil((resetAtMs - dateMs) / 1000))}`,
    },
  });
}

function createPendingSessionApplauseStore(): {
  resolveSession: (response: Response) => void;
  store: ApplauseStore;
} {
  let settleSession: ((response: Response) => void) | undefined;
  const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
    if (String(input) === '/api/auth/session') {
      return new Promise<Response>((resolve) => {
        settleSession = resolve;
      });
    }
    if (String(input) === '/api/v1/characters/applause/quota') {
      return Promise.resolve(quotaResponse(200));
    }
    return new Promise<Response>(() => undefined);
  });

  return {
    resolveSession(response) {
      if (!settleSession) throw new Error('Session request has not started');
      settleSession(response);
    },
    store: new ApplauseStore({
      fetch: fetchMock as unknown as typeof fetch,
      wallNow: Date.now,
      monoNow: Date.now,
      setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
      clearTimeout: (timer) => clearTimeout(timer),
    }),
  };
}

class QuotaProbeStore extends InertApplauseStore {
  private quotaSnapshot: ApplauseQuotaSnapshot = {
    state: 'unknown',
    limit: 200,
    remaining: 200,
    pending: 0,
    inFlight: 0,
    hasLocalAuthority: false,
    effectiveRemaining: 200,
    limitingDimension: 'account',
  };

  private readonly quotaListeners = new Set<() => void>();
  private quotaVersion = 0;

  subscribeQuota = (listener?: () => void): (() => void) => {
    if (!listener) return () => undefined;
    this.quotaListeners.add(listener);
    return () => this.quotaListeners.delete(listener);
  };

  getQuotaSnapshot = (): ApplauseQuotaSnapshot => this.quotaSnapshot;

  bindAuthSession = (): void => {
    this.quotaSnapshot = {
      ...this.quotaSnapshot,
      state: 'unknown',
      remaining: 200,
      hasLocalAuthority: false,
    };
    this.quotaListeners.forEach((listener) => listener());
  };

  ensureQuota = vi.fn(async (): Promise<void> => {
    this.quotaVersion += 1;
    this.quotaSnapshot = {
      ...this.quotaSnapshot,
      state: 'authoritative',
      remaining: 200 - this.quotaVersion,
      hasLocalAuthority: true,
    };
    this.quotaListeners.forEach((listener) => listener());
  });
}

function mockAuthSessionChannel() {
  const listeners = new Map<string, Set<(event: MessageEvent) => void>>();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'BroadcastChannel');
  class MockBroadcastChannel {
    constructor(private readonly name: string) { }

    addEventListener(type: string, callback: unknown): void {
      if (type !== 'message') return;
      const channelListeners = listeners.get(this.name) ?? new Set();
      channelListeners.add(callback as (event: MessageEvent) => void);
      listeners.set(this.name, channelListeners);
    }

    removeEventListener(type: string, callback: unknown): void {
      if (type !== 'message') return;
      listeners.get(this.name)?.delete(callback as (event: MessageEvent) => void);
    }

    postMessage(): void { }

    close(): void { }
  }

  Object.defineProperty(globalThis, 'BroadcastChannel', {
    configurable: true,
    writable: true,
    value: MockBroadcastChannel,
  });

  return {
    emit(data: unknown): void {
      listeners.get('daoyuan:auth:v1')?.forEach((listener) => {
        listener(new MessageEvent('message', { data }));
      });
    },
    emitResult(data: unknown): void {
      listeners.get(AUTH_RESULT_CHANNEL_NAME)?.forEach((listener) => {
        listener(new MessageEvent('message', { data }));
      });
    },
    restore(): void {
      if (previous) Object.defineProperty(globalThis, 'BroadcastChannel', previous);
      else Reflect.deleteProperty(globalThis, 'BroadcastChannel');
    },
  };
}

function renderProvider(
  applauseStore: ApplauseStorePort | null = new InertApplauseStore(),
  onStore?: (store: ApplauseStorePort) => void,
  children: ReactNode = <Probe />,
) {
  return render(
    <ToastProvider>
      <ApplauseProvider
        {...(applauseStore ? { store: applauseStore } : {})}
        enableLifecycle={false}
      >
        {onStore ? <StoreCapture onStore={onStore} /> : null}
        <AuthClientComposition>{children}</AuthClientComposition>
      </ApplauseProvider>
    </ToastProvider>,
  );
}

async function clickDiscordLogin(): Promise<void> {
  const consent = screen.queryByRole('checkbox', {
    name: '我已阅读并同意',
  }) ?? await screen.findByRole('checkbox', {
    name: '我已阅读并同意',
  });
  const login = screen.queryByRole('button', {
    name: /使用 Discord 登录/u,
  }) ?? await screen.findByRole('button', {
    name: /使用 Discord 登录/u,
  });
  await act(async () => {
    fireEvent.click(consent);
    fireEvent.click(login);
    await Promise.resolve();
    await Promise.resolve();
  });
}

function readDiscordStartRequest() {
  const request = submittedStarts.at(-1);
  if (!request) throw new Error('Expected a submitted Discord start form');
  return request;
}

function advertiseExternalAuthCapability(
  parent: Window,
  bridgeId: string,
  cookieRoundTripAvailable = true,
): void {
  if (cookieRoundTripAvailable) {
    const fetchMock = vi.mocked(globalThis.fetch);
    const delegate = fetchMock.getMockImplementation();
    let probeRequests = 0;
    fetchMock.mockImplementation((input, init) => {
      if (String(input) === '/api/auth/embed/cookie-probe') {
        probeRequests += 1;
        return Promise.resolve(Response.json(encodeEmbedCookieProbeResponse(
          probeRequests % 2 === 1
            ? { operation: 'issued', challenge: 'c'.repeat(43) }
            : { operation: 'confirmed', cookieRoundTrip: 'available' },
        )));
      }
      if (!delegate) throw new Error(`Unexpected request ${String(input)}`);
      return delegate(input, init);
    });
  }
  act(() => {
    window.dispatchEvent(new MessageEvent('message', {
      data: encodeExternalAuthHostCapability({
        source: EXTERNAL_AUTH_HOST_SOURCE,
        type: 'external-auth-capability',
        bridgeId,
      }),
      origin: 'tauri://localhost',
      source: parent,
    }));
  });
}

function externalAuthOpenCalls(parent: Window) {
  return vi.mocked(parent.postMessage).mock.calls.filter(([message]) => (
    decodeExternalAuthOpenRequest(message) !== null
  ));
}

describe('AuthProvider', () => {
  beforeEach(() => {
    submittedStarts = [];
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
      expect(this.method).toBe('post');
      expect(new URL(this.action).pathname).toBe('/api/auth/discord/start');
      expect(this.target).toBe('_blank');
      const value = new FormData(this).get('request');
      const decoded = decodeDiscordAuthStartRequest(JSON.parse(String(value)));
      if (!decoded) throw new Error('Expected a current Discord start form');
      submittedStarts.push(decoded);
    });
    if (originalIndexedDbDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', originalIndexedDbDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'indexedDB');
    }
    pathname = '/v52';
    document.body.removeAttribute('data-auth-allowed');
    document.body.removeAttribute('data-consumer-allowed');
    window.sessionStorage.clear();
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(document, 'hasStorageAccess', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({ matches: false }),
    });
  });

  afterEach(() => {
    if (vi.isFakeTimers()) {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
    vi.restoreAllMocks();
    if (originalIndexedDbDescriptor) {
      Object.defineProperty(globalThis, 'indexedDB', originalIndexedDbDescriptor);
    } else {
      Reflect.deleteProperty(globalThis, 'indexedDB');
    }
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(document, 'hasStorageAccess', {
      configurable: true,
      value: undefined,
    });
    if (originalParentDescriptor) {
      Object.defineProperty(window, 'parent', originalParentDescriptor);
    }
    window.history.replaceState(null, '', '/');
  });

  it('keeps anonymous page loads passive until settings request the session', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ authenticated: false }),
    );
    renderProvider();
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));

    expect(await screen.findByRole('heading', { name: '设置' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('navigation', { name: '设置分区' })).getByText('账户'),
    ).toHaveAttribute('aria-current', 'page');
    const login = await screen.findByRole('button', { name: /使用 Discord 登录/u });
    expect(login).toBeDisabled();
    expect(screen.getByText(
      '当前登录只向 Discord 申请账户标识、昵称和头像；历史授权附带的邮箱与服务器列表不会使用或保存。',
    )).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: '我已阅读并同意' })).not.toBeChecked();
    expect(screen.getByRole('link', { name: '《协议与声明》' }))
      .toHaveAttribute('href', '/legal/disclaimer');
    expect(screen.queryByRole('link', { name: '《道渊 WIKI 用户协议》' }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '《道渊WIKI 隐私政策》' }))
      .not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/session', expect.objectContaining({
      cache: 'no-store',
      credentials: 'include',
    }));
  });

  it.each(['require applause', 'require applause consumer'])(
    'keeps settings open when an earlier %s check completes',
    async (action) => {
      let resolveSession!: (response: Response) => void;
      const session = new Promise<Response>((resolve) => { resolveSession = resolve; });
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        if (String(input) === '/api/auth/session') return session;
        throw new Error(`Unexpected request ${String(input)}`);
      });
      renderProvider();

      await userEvent.click(screen.getByRole('button', { name: action }));
      await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
      expect(await screen.findByRole('heading', { name: '设置' })).toBeInTheDocument();
      await act(async () => {
        resolveSession(Response.json(encodeAuthSessionResponse({
          authenticated: false,
          reason: 'cookie-missing',
        })));
      });

      expect(screen.getByRole('heading', { name: '设置' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /使用 Discord 登录/u })).toHaveLength(1);
    },
  );

  it('renders the Discord avatar and falls back to the account initial when it fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        ...AUTHENTICATED_SESSION,
        profile: {
          ...AUTHENTICATED_SESSION.profile,
          avatarUrl: '/api/auth/discord/avatar',
        },
      }),
    );
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
    const avatar = await screen.findByRole('img', { name: '道友 的 Discord 头像' });
    expect(avatar).toHaveAttribute('src', '/api/auth/discord/avatar');

    fireEvent.error(avatar);

    expect(screen.queryByRole('img', { name: '道友 的 Discord 头像' })).not.toBeInTheDocument();
    expect(screen.getByText('道', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('赞数')).toBeInTheDocument();
    expect(screen.getByText('已连接', { exact: true })).toBeInTheDocument();
  });

  it('keeps cancellation visible in settings and permits a fresh consented login', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ authenticated: false }),
    );
    const popup = {
      closed: false,
      focus: vi.fn(),
      location: { replace: vi.fn() },
    } as unknown as Window;
    vi.spyOn(window, 'open').mockReturnValue(popup);
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
    await clickDiscordLogin();

    expect(submittedStarts).toHaveLength(1);
    expect(window.open).not.toHaveBeenCalled();
    expect(readDiscordStartRequest()).toEqual(
      expect.objectContaining({
        surface: 'settings',
        mode: 'popup',
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      }),
    );

    const message = new MessageEvent('message', {
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE,
        requestId: readDiscordStartRequest().requestId,
        ok: false,
        surface: 'settings',
        error: 'cancelled',
      }),
      origin: window.location.origin,
    });
    Object.defineProperties(popup, {
      window: { value: popup },
      postMessage: { value: vi.fn() },
    });
    Object.defineProperty(message, 'source', { value: popup });
    await act(async () => {
      window.dispatchEvent(message);
      await Promise.resolve();
    });

    expect(await screen.findByRole('alert')).toHaveTextContent('已取消 Discord 登录');
    expect(screen.getByRole('heading', { name: '设置' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '使用 Discord 登录' })).toBeDisabled();
    await clickDiscordLogin();
    expect(submittedStarts).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('requires fresh settings consent after closing and forwards manual confirmation for the new attempt', async () => {
    let authenticated = false;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') {
        return Response.json(authenticated ? AUTHENTICATED_SESSION : { authenticated: false });
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();
    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
    await clickDiscordLogin();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '已完成授权，继续' })).toBeEnabled();
    const previousRequestId = readDiscordStartRequest().requestId;
    await userEvent.click(screen.getByRole('button', { name: '关闭' }));
    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
    expect(await screen.findByRole('button', { name: /使用 Discord 登录/u })).toBeDisabled();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    await clickDiscordLogin();
    expect(readDiscordStartRequest().requestId).not.toBe(previousRequestId);
    authenticated = true;
    await userEvent.click(screen.getByRole('button', { name: '已完成授权，继续' }));
    expect(await screen.findByText('道友')).toBeInTheDocument();
    expect(submittedStarts).toHaveLength(2);
    expect(screen.queryByRole('button', { name: '已完成授权，继续' })).not.toBeInTheDocument();
  });

  it('submits the embed OAuth form only after explicit legal consent', async () => {
    pathname = '/embed/v52/characters/example';
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ authenticated: false }),
    );
    vi.spyOn(window, 'open').mockReturnValue(null);
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    const login = await screen.findByRole('button', { name: /使用 Discord 登录/u });
    expect(login).toBeDisabled();
    expect(window.open).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: '《协议与声明》' }))
      .toHaveAttribute('href', '/legal/disclaimer');
    expect(screen.queryByRole('link', { name: '《道渊 WIKI 用户协议》' }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '《道渊WIKI 隐私政策》' }))
      .not.toBeInTheDocument();
    await clickDiscordLogin();

    expect(submittedStarts).toHaveLength(1);
    expect(window.open).not.toHaveBeenCalled();
    expect(screen.queryByText('无法打开授权窗口，请允许弹窗后再次点击登录')).not.toBeInTheDocument();
  });

  it('allows initially blocked embed storage to request access from the confirmed login click', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const requestStorageAccess = vi.fn(async () => undefined);
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') {
        return Response.json(encodeAuthSessionResponse({ authenticated: false, reason: 'cookie-missing' }));
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require applause consumer' }));
    expect(await screen.findByRole('button', { name: /使用 Discord 登录/u })).toBeDisabled();
    expect(requestStorageAccess).not.toHaveBeenCalled();
    await clickDiscordLogin();

    expect(requestStorageAccess).toHaveBeenCalledTimes(1);
    expect(submittedStarts).toHaveLength(1);
    expect(fetchMock).not.toHaveBeenCalledWith('/api/auth/embed/cookie-probe', expect.anything());
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '已完成授权，继续' })).toBeEnabled();
  });

  it('continues a denied storage request with the same consent and drops it when the prompt closes', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const requestStorageAccess = vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input) === '/api/auth/embed/cookie-probe') {
        const request = decodeEmbedCookieProbeRequest(JSON.parse(String(init?.body)));
        return Response.json(encodeEmbedCookieProbeResponse(request?.operation === 'issue'
          ? { operation: 'issued', challenge: 'c'.repeat(43) }
          : { operation: 'confirmed', cookieRoundTrip: 'available' }));
      }
      if (String(input) === '/api/auth/session') {
        return Response.json(encodeAuthSessionResponse({ authenticated: false, reason: 'cookie-missing' }));
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require applause consumer' }));
    await clickDiscordLogin();
    expect(submittedStarts).toHaveLength(0);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: '继续 Discord 登录' }));
    expect(submittedStarts).toHaveLength(1);
    expect(requestStorageAccess).toHaveBeenCalledTimes(1);
    expect(readDiscordStartRequest().legalVersion).toBe(DAOYUAN_WIKI_LEGAL_VERSION);

    await userEvent.click(screen.getByRole('button', { name: '关闭' }));
    await userEvent.click(screen.getByRole('button', { name: 'require applause consumer' }));
    expect(await screen.findByRole('button', { name: /使用 Discord 登录/u })).toBeDisabled();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.queryByRole('button', { name: '已完成授权，继续' })).not.toBeInTheDocument();
    await clickDiscordLogin();
    expect(requestStorageAccess).toHaveBeenCalledTimes(2);
    expect(submittedStarts).toHaveLength(1);
  });

  it('uses the external relay when the verified parent advertises TauriTavern capability', async () => {
    pathname = '/embed/v52/characters/example';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const requestStorageAccess = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const attemptId = 'a'.repeat(32);
    const pollSecret = 's'.repeat(43);
    const bridgeId = 'b'.repeat(32);
    const startUrl = `http://localhost:3000/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fv52%2Fcharacters%2Fexample&attemptId=${attemptId}`;
    let authenticated = false;
    let resolveResult: ((response: Response) => void) | undefined;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        return Response.json(authenticated ? AUTHENTICATED_SESSION : { authenticated: false });
      }
      if (url === '/api/auth/embed/external/attempt') {
        return Response.json(encodeExternalAuthAttemptCreateResponse({
          attemptId,
          pollSecret,
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          startUrl,
        }), { status: 201 });
      }
      if (url === '/api/auth/embed/external/attempt/result') {
        return new Promise<Response>((resolve) => {
          resolveResult = resolve;
        });
      }
      throw new Error(`Unexpected request ${url}`);
    });
    renderProvider();
    advertiseExternalAuthCapability(parent, bridgeId);

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    await clickDiscordLogin();

    expect(await screen.findByText(
      '已请求系统浏览器打开 Discord。完成授权后返回 TauriTavern，本页面会自动继续。',
    )).toBeInTheDocument();
    expect(requestStorageAccess).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(externalAuthOpenCalls(parent)).toHaveLength(1);
    expect(externalAuthOpenCalls(parent)[0]?.[1]).toBe('tauri://localhost');
    const openRequest = decodeExternalAuthOpenRequest(
      externalAuthOpenCalls(parent)[0]?.[0],
    );
    expect(openRequest).toMatchObject({ bridgeId, href: startUrl });
    expect(JSON.stringify(externalAuthOpenCalls(parent)[0]?.[0]))
      .not.toContain(pollSecret);

    await waitFor(() => expect(resolveResult).toBeDefined());
    authenticated = true;
    await act(async () => {
      resolveResult?.(Response.json(encodeExternalAuthAttemptResultResponse({
        status: 'succeeded',
      })));
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();
      expect(screen.getByTestId('auth-status')).toHaveTextContent(/^authenticated$/u);
    });
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/embed/external/attempt',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/auth/embed/external/attempt/result',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });

  it.each(['applause', 'settings', 'settings-logout-retry'] as const)('restores persistent authorization for the first %s action', async (action) => {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: new IDBFactory(),
    });
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: webcrypto,
    });
    const bridgeId = 'b'.repeat(32);
    let createdAttempt: BoundDpopAttemptEnvelope | undefined;
    let cookieProbeCount = 0;
    let deferSessionRead = false;
    let resolveDeferredSession: ((response: Response) => void) | undefined;
    const store = new ApplauseStore(undefined);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        if (deferSessionRead) {
          return new Promise<Response>((resolve) => {
            resolveDeferredSession = resolve;
          });
        }
        return Response.json(encodeAuthSessionResponse({
          authenticated: false,
          reason: 'cookie-missing',
        }));
      }
      if (url === '/api/auth/logout') return new Response(null, { status: 204 });
      if (url === '/api/auth/embed/cookie-probe') {
        cookieProbeCount += 1;
        return Response.json(encodeEmbedCookieProbeResponse(
          cookieProbeCount === 1
            ? {
              operation: 'issued',
              challenge: 'c'.repeat(43),
            }
            : {
              operation: 'confirmed',
              cookieRoundTrip: 'unavailable',
            },
        ));
      }
      if (url === '/api/auth/dpop/attempt') {
        createdAttempt = JSON.parse(String(init?.body)) as BoundDpopAttemptEnvelope;
        return Response.json(encodeDpopAttemptCreateResponse({
          attempt: createdAttempt,
          pollSecret: 'p'.repeat(43),
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          startUrl: (
            `http://localhost:3000/api/auth/discord/start?mode=dpop`
            + `&attemptId=${createdAttempt.data.attemptId}`
          ),
        }), { status: 201 });
      }
      if (url === '/api/auth/dpop/attempt/result') {
        if (!createdAttempt) throw new Error('DPoP attempt was not created');
        return Response.json(encodeDpopAttemptResultResponse({
          status: 'succeeded',
          attempt: createdAttempt,
          grant: dpopGrant(createdAttempt.data.jkt),
        }));
      }
      if (url === '/api/auth/dpop/token') {
        return Response.json(encodeDpopTokenExchangeSuccess({
          consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
          tokenType: 'DPoP',
          accessToken: 'access.header.signature',
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
        }));
      }
      if (url.startsWith('http://localhost:3000/api/v1/characters/applause/quota')) {
        return quotaResponse(200);
      }
      throw new Error(`Unexpected request ${url}`);
    });

    try {
      const initialView = renderProvider(store);
      advertiseExternalAuthCapability(parent, bridgeId, false);
      await userEvent.click(screen.getByRole('button', {
        name: 'require applause consumer',
      }));
      await clickDiscordLogin();

      await waitFor(() => {
        expect(screen.getByTestId('consumer-authorizations')).toHaveTextContent('1');
      });
      expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
      expect(parent.postMessage).toHaveBeenCalledWith(
        expect.anything(),
        'tauri://localhost',
      );
      const openRequest = decodeExternalAuthOpenRequest(
        vi.mocked(parent.postMessage).mock.calls.at(-1)?.[0],
      );
      expect(openRequest?.href).toMatch(
        /^http:\/\/localhost:3000\/api\/auth\/discord\/start\?mode=dpop&attemptId=/u,
      );

      await store.ensureQuota();
      const quotaCall = fetchMock.mock.calls.find(([input]) => (
        String(input) === 'http://localhost:3000/api/v1/characters/applause/quota'
      ));
      const headers = new Headers(quotaCall?.[1]?.headers);
      expect(headers.get('Authorization')).toBe('DPoP access.header.signature');
      expect(headers.get('DPoP')).toMatch(/^[^.]+\.[^.]+\.[^.]+$/u);
      expect(quotaCall?.[1]?.credentials).toBe('omit');
      expect(window.sessionStorage.length).toBe(0);

      initialView.unmount();
      fetchMock.mockClear();
      if (action !== 'applause') {
        pathname = '/v52';
        window.history.replaceState(null, '', pathname);
        if (originalParentDescriptor) Object.defineProperty(window, 'parent', originalParentDescriptor);
        renderProvider(new ApplauseStore(undefined));
        await userEvent.click(screen.getByRole('button', { name: 'open settings' }));

        expect(await screen.findByText('已连接')).toBeInTheDocument();
        expect(screen.getByText(/现在可以点赞/)).toBeInTheDocument();
        expect(screen.getByText('赞数')).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: '使用 Discord 登录' })).not.toBeInTheDocument();
        expect(screen.getAllByRole('button', { name: '退出登录' })).toHaveLength(1);
        expect(screen.queryByRole('img')).not.toBeInTheDocument();
        expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
        expect(screen.getByTestId('auth-session-key')).toBeEmptyDOMElement();

        await userEvent.click(screen.getByRole('button', { name: '关闭' }));
        await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
        expect(await screen.findByRole('heading', { name: '登录后点赞' })).toBeInTheDocument();
        expect(document.body.dataset.authAllowed).toBe('false');
        await userEvent.click(screen.getByRole('button', { name: '关闭' }));
        await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
        const blockedOpen = action === 'settings-logout-retry'
          ? vi.spyOn(globalThis.indexedDB, 'open').mockImplementation(() => {
              throw new DOMException('Storage unavailable', 'InvalidStateError');
            })
          : undefined;
        const blockedDelete = action === 'settings-logout-retry'
          ? vi.spyOn(globalThis.indexedDB, 'deleteDatabase').mockImplementation(() => {
              throw new DOMException('Storage unavailable', 'InvalidStateError');
            })
          : undefined;
        await userEvent.click(await screen.findByRole('button', { name: '退出登录' }));
        if (blockedOpen && blockedDelete) {
          expect(await screen.findByRole('alert')).toHaveTextContent('无法安全保存登录凭据');
          expect(screen.queryByText('已连接')).not.toBeInTheDocument();
          blockedOpen.mockRestore();
          blockedDelete.mockRestore();
          await userEvent.click(screen.getByRole('button', { name: '查看账户错误' }));
          await userEvent.click(screen.getByRole('button', { name: '重试退出登录' }));
          await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
        }
        expect(await screen.findByRole('button', { name: '使用 Discord 登录' })).toBeDisabled();
        expect(screen.queryByText('已连接')).not.toBeInTheDocument();
        expect(screen.getByTestId('consumer-authorizations')).toHaveTextContent('0');
        return;
      }
      deferSessionRead = true;
      // A fresh embed restores DPoP before it knows Cookie session status.
      // Hold that lazy session read open to exercise the first-applause race.
      const restoredStore = new ApplauseStore({
        fetch: fetchMock as unknown as typeof fetch,
        wallNow: Date.now,
        monoNow: Date.now,
        setTimeout: () => 1 as unknown as ReturnType<typeof setTimeout>,
        clearTimeout: () => undefined,
      });
      renderProvider(restoredStore, undefined, (
        <>
          <Probe />
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </>
      ));

      await waitFor(() => {
        expect(screen.getByTestId('consumer-authorizations')).toHaveTextContent('1');
      });
      expect(screen.getByTestId('auth-status')).toHaveTextContent('unknown');

      await userEvent.click(screen.getByRole('button', {
        name: '为 林若悠 点赞',
      }));
      expect(restoredStore.getCharacterSnapshot(2).optimisticDelta).toBe(1);
      await waitFor(() => expect(resolveDeferredSession).toBeDefined());

      await act(async () => {
        resolveDeferredSession?.(Response.json(encodeAuthSessionResponse({
          authenticated: false,
          reason: 'cookie-missing',
        })));
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
        expect(fetchMock.mock.calls.some(([input]) => (
          String(input) === (
            'http://localhost:3000/api/v1/characters/applause/quota?characterId=2'
          )
        ))).toBe(true);
      });
      const restoredQuotaCall = fetchMock.mock.calls.find(([input]) => (
        String(input) === (
          'http://localhost:3000/api/v1/characters/applause/quota?characterId=2'
        )
      ));
      expect(restoredQuotaCall?.[1]?.credentials).toBe('omit');
      expect(restoredStore.getCharacterSnapshot(2).optimisticDelta).toBe(1);
    } finally {
      if (originalCrypto) {
        Object.defineProperty(globalThis, 'crypto', originalCrypto);
      }
    }
  });

  it('confirms the external result with a fresh session read after a cross-tab refresh', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const channel = mockAuthSessionChannel();
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const attemptId = 'a'.repeat(32);
    let resolveResult: ((response: Response) => void) | undefined;
    let sessionRequestCount = 0;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        sessionRequestCount += 1;
        if (sessionRequestCount <= 2) return Response.json({ authenticated: false });
        if (sessionRequestCount === 3) return Response.json(AUTHENTICATED_SESSION);
        return Response.json(encodeAuthSessionResponse({
          authenticated: false,
          reason: 'cookie-missing',
        }));
      }
      if (url === '/api/auth/embed/external/attempt') {
        return Response.json(encodeExternalAuthAttemptCreateResponse({
          attemptId,
          pollSecret: 's'.repeat(43),
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          startUrl: `http://localhost:3000/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${attemptId}`,
        }), { status: 201 });
      }
      if (url === '/api/auth/embed/external/attempt/result') {
        return new Promise<Response>((resolve) => {
          resolveResult = resolve;
        });
      }
      throw new Error(`Unexpected request ${url}`);
    });

    try {
      renderProvider();
      advertiseExternalAuthCapability(parent, 'b'.repeat(32));

      await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
      await clickDiscordLogin();
      await waitFor(() => expect(resolveResult).toBeDefined());

      await act(async () => {
        channel.emit({ schemaVersion: 1, type: 'session-changed' });
        await Promise.resolve();
      });
      await waitFor(() => {
        expect(screen.getByTestId('auth-session-key'))
          .toHaveTextContent(AUTHENTICATED_SESSION.sessionKey);
      });

      await act(async () => {
        resolveResult?.(Response.json(encodeExternalAuthAttemptResultResponse({
          status: 'succeeded',
        })));
        await Promise.resolve();
      });

      expect(await screen.findByText(
        'Discord 授权已完成，但 TauriTavern 没能保存登录状态。请更新 TauriTavern 或系统 WebView 后再试。',
      )).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: '登录后点赞' })).toBeInTheDocument();
      expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
      expect(screen.queryByText('Discord 已连接')).not.toBeInTheDocument();
      expect(sessionRequestCount).toBe(4);
      expect(fetchMock.mock.calls.filter(([input]) => (
        String(input) === '/api/auth/session'
      ))).toHaveLength(4);
    } finally {
      channel.restore();
    }
  });

  it('aborts external final session confirmation when the prompt is dismissed', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const attemptId = 'a'.repeat(32);
    let sessionRequestCount = 0;
    let finalSessionSignal: AbortSignal | undefined;
    let markFinalSessionStarted: (() => void) | undefined;
    const finalSessionStarted = new Promise<void>((resolve) => {
      markFinalSessionStarted = resolve;
    });
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        sessionRequestCount += 1;
        if (sessionRequestCount <= 2) return Response.json({ authenticated: false });
        finalSessionSignal = init?.signal ?? undefined;
        markFinalSessionStarted?.();
        return new Promise<Response>((_resolve, reject) => {
          finalSessionSignal?.addEventListener('abort', () => {
            reject(finalSessionSignal?.reason instanceof Error
              ? finalSessionSignal.reason
              : new DOMException('Auth attempt cancelled', 'AbortError'));
          }, { once: true });
        });
      }
      if (url === '/api/auth/embed/external/attempt') {
        return Response.json(encodeExternalAuthAttemptCreateResponse({
          attemptId,
          pollSecret: 's'.repeat(43),
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          startUrl: `http://localhost:3000/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${attemptId}`,
        }), { status: 201 });
      }
      if (url === '/api/auth/embed/external/attempt/result') {
        return Response.json(encodeExternalAuthAttemptResultResponse({ status: 'succeeded' }));
      }
      throw new Error(`Unexpected request ${url}`);
    });

    renderProvider();
    advertiseExternalAuthCapability(parent, 'b'.repeat(32));

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    await clickDiscordLogin();
    await act(async () => {
      await finalSessionStarted;
    });

    expect(finalSessionSignal?.aborted).toBe(false);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '关闭' }));
      await Promise.resolve();
    });

    expect(finalSessionSignal?.aborted).toBe(true);
    expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent('unauthenticated');
    });
  });

  it.each([
    {
      name: '网络中断',
      finalSession: () => Promise.reject(new TypeError('offline')),
      expectedMessage: '暂时无法连接登录服务。请检查网络后再试。',
      expectedStatus: 'error',
    },
    {
      name: '登录请求已失效',
      finalSession: () => Promise.resolve(new Response(null, { status: 400 })),
      expectedMessage: '这次登录请求已经失效，请重新登录。',
      expectedStatus: 'error',
    },
    {
      name: '登录已失效',
      finalSession: () => Promise.resolve(new Response(null, { status: 401 })),
      expectedMessage: '这次登录已经失效，请重新登录。',
      expectedStatus: 'error',
    },
    {
      name: '当前页面无权继续',
      finalSession: () => Promise.resolve(new Response(null, { status: 403 })),
      expectedMessage: '当前页面无法继续登录。请刷新页面后再试。',
      expectedStatus: 'error',
    },
    {
      name: '服务端暂时不可用',
      finalSession: () => Promise.resolve(new Response('<html>unavailable</html>', { status: 503 })),
      expectedMessage: '登录服务暂时不可用，请稍后再试。',
      expectedStatus: 'error',
    },
    {
      name: '其它非成功响应',
      finalSession: () => Promise.resolve(new Response(null, { status: 409 })),
      expectedMessage: '登录请求没有成功。请刷新页面后再试。',
      expectedStatus: 'error',
    },
    {
      name: 'JSON 无法解析',
      finalSession: () => Promise.resolve(new Response('{', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })),
      expectedMessage: '登录结果没有正确传回来。请刷新页面后再试。',
      expectedStatus: 'error',
    },
    {
      name: '响应不符合会话协议',
      finalSession: () => Promise.resolve(Response.json({ unexpected: true })),
      expectedMessage: '登录结果没有正确传回来。请刷新页面后再试。',
      expectedStatus: 'error',
    },
    {
      name: '当前应用没有收到 Cookie',
      finalSession: () => Promise.resolve(Response.json(encodeAuthSessionResponse({
        authenticated: false,
        reason: 'cookie-missing',
      }))),
      expectedMessage: 'Discord 授权已完成，但 TauriTavern 没能保存登录状态。请更新 TauriTavern 或系统 WebView 后再试。',
      expectedStatus: 'unauthenticated',
    },
    {
      name: 'Cookie 中的会话无效',
      finalSession: () => Promise.resolve(Response.json(encodeAuthSessionResponse({
        authenticated: false,
        reason: 'session-invalid',
      }))),
      expectedMessage: 'Discord 授权已完成，但登录状态没有生效。请重新登录。',
      expectedStatus: 'unauthenticated',
    },
  ])('shows a specific user-facing error when final session confirmation hits $name', async ({
    finalSession,
    expectedMessage,
    expectedStatus,
  }) => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const attemptId = 'a'.repeat(32);
    let sessionRequestCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        sessionRequestCount += 1;
        if (sessionRequestCount <= 2) return Response.json({ authenticated: false });
        return await finalSession();
      }
      if (url === '/api/auth/embed/external/attempt') {
        return Response.json(encodeExternalAuthAttemptCreateResponse({
          attemptId,
          pollSecret: 's'.repeat(43),
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          startUrl: `http://localhost:3000/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${attemptId}`,
        }), { status: 201 });
      }
      if (url === '/api/auth/embed/external/attempt/result') {
        return Response.json(encodeExternalAuthAttemptResultResponse({ status: 'succeeded' }));
      }
      throw new Error(`Unexpected request ${url}`);
    });
    renderProvider();
    advertiseExternalAuthCapability(parent, 'b'.repeat(32));

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    await clickDiscordLogin();

    expect(await screen.findByText(expectedMessage, {}, { timeout: 3_000 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '登录后点赞' })).toBeInTheDocument();
    expect(screen.getByTestId('auth-status')).toHaveTextContent(expectedStatus);
    expect(screen.queryByText('Discord 已连接')).not.toBeInTheDocument();
  });

  it('does not fall back to WebView storage access or a popup when the external relay fails', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const requestStorageAccess = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        return Response.json({ authenticated: false });
      }
      if (url === '/api/auth/embed/external/attempt') {
        return Response.json({ error: 'unavailable' }, { status: 503 });
      }
      throw new Error(`Unexpected request ${url}`);
    });
    renderProvider();
    advertiseExternalAuthCapability(parent, 'b'.repeat(32));

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    await clickDiscordLogin();

    expect(await screen.findByText('登录服务暂时不可用，请稍后再试。')).toBeInTheDocument();
    expect(requestStorageAccess).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    expect(externalAuthOpenCalls(parent)).toHaveLength(0);
  });

  it('settles an external cancellation inline without probing WebView storage', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const requestStorageAccess = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const attemptId = 'a'.repeat(32);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/auth/session') return Response.json({ authenticated: false });
      if (url === '/api/auth/embed/external/attempt') {
        return Response.json(encodeExternalAuthAttemptCreateResponse({
          attemptId,
          pollSecret: 's'.repeat(43),
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          startUrl: `http://localhost:3000/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${attemptId}`,
        }), { status: 201 });
      }
      if (url === '/api/auth/embed/external/attempt/result') {
        return Response.json(encodeExternalAuthAttemptResultResponse({ status: 'cancelled' }));
      }
      throw new Error(`Unexpected request ${url}`);
    });
    renderProvider();
    advertiseExternalAuthCapability(parent, 'b'.repeat(32));

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    await clickDiscordLogin();

    expect(await screen.findByText('已取消 Discord 登录')).toBeInTheDocument();
    expect(requestStorageAccess).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });

  it('aborts external polling when the login dialog is dismissed', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const attemptId = 'a'.repeat(32);
    let attemptSignal: AbortSignal | undefined;
    const resultFetch = vi.fn();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/session') return Response.json({ authenticated: false });
      if (url === '/api/auth/embed/external/attempt') {
        attemptSignal = init?.signal ?? undefined;
        return Response.json(encodeExternalAuthAttemptCreateResponse({
          attemptId,
          pollSecret: 's'.repeat(43),
          expiresAt: new Date(Date.now() + 5 * 60 * 1_000).toISOString(),
          startUrl: `http://localhost:3000/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${attemptId}`,
        }), { status: 201 });
      }
      if (url === '/api/auth/embed/external/attempt/result') {
        resultFetch();
        return Response.json(encodeExternalAuthAttemptResultResponse({ status: 'pending' }));
      }
      throw new Error(`Unexpected request ${url}`);
    });
    renderProvider();
    advertiseExternalAuthCapability(parent, 'b'.repeat(32));

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    await clickDiscordLogin();
    await screen.findByText(
      '已请求系统浏览器打开 Discord。完成授权后返回 TauriTavern，本页面会自动继续。',
    );
    await userEvent.click(screen.getByRole('button', { name: '关闭' }));

    expect(attemptSignal?.aborted).toBe(true);
    expect(resultFetch).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();
  });

  it('aborts a hanging external poll at the server deadline', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-21T08:00:00.000Z'));
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    const parent = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    const attemptId = 'a'.repeat(32);
    let pollSignal: AbortSignal | undefined;
    const resultFetch = vi.fn();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/session') return Response.json({ authenticated: false });
      if (url === '/api/auth/embed/external/attempt') {
        return Response.json(encodeExternalAuthAttemptCreateResponse({
          attemptId,
          pollSecret: 's'.repeat(43),
          expiresAt: new Date(Date.now() + 1_000).toISOString(),
          startUrl: `http://localhost:3000/api/auth/discord/start?surface=embed&mode=external&returnTo=%2Fembed%2Fapplause&attemptId=${attemptId}`,
        }), { status: 201 });
      }
      if (url === '/api/auth/embed/external/attempt/result') {
        resultFetch();
        pollSignal = init?.signal ?? undefined;
        return await new Promise<Response>((_resolve, reject) => {
          pollSignal?.addEventListener('abort', () => {
            reject(pollSignal?.reason instanceof Error
              ? pollSignal.reason
              : new Error('External poll aborted'));
          }, { once: true });
        });
      }
      throw new Error(`Unexpected request ${url}`);
    });

    try {
      renderProvider();
      advertiseExternalAuthCapability(parent, 'b'.repeat(32));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'require applause' }));
        await Promise.resolve();
      });
      await clickDiscordLogin();
      await act(async () => {
        await Promise.resolve();
        await vi.advanceTimersByTimeAsync(1_001);
      });

      expect(resultFetch).toHaveBeenCalledTimes(1);
      expect(pollSignal?.aborted).toBe(true);
      expect(screen.getByText(
        '等待授权结果超时。请确认已完成 Discord 授权，然后重新登录。',
      )).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('settles an embed OAuth cancellation without leaving the result wait notice', async () => {
    pathname = '/embed/v52/characters/example';
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ authenticated: false }),
    );
    const popup = {
      closed: false,
      focus: vi.fn(),
      location: { replace: vi.fn() },
    } as unknown as Window;
    vi.spyOn(window, 'open').mockReturnValue(popup);
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    await clickDiscordLogin();

    const message = new MessageEvent('message', {
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE,
        requestId: readDiscordStartRequest().requestId,
        ok: false,
        surface: 'embed',
        error: 'cancelled',
      }),
      origin: window.location.origin,
    });
    Object.defineProperties(popup, {
      window: { value: popup },
      postMessage: { value: vi.fn() },
    });
    Object.defineProperty(message, 'source', { value: popup });
    await act(async () => {
      window.dispatchEvent(message);
      await Promise.resolve();
    });

    expect(await screen.findByText('已取消 Discord 登录')).toBeInTheDocument();
    expect(screen.queryByText(/正在等待授权结果/u)).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('keeps the embed attempt retryable without a popup handle when storage access is unavailable', async () => {
    vi.useFakeTimers();
    pathname = '/embed/v52/characters/example';
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') return Response.json({ authenticated: false });
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'require applause' }));
    });
    await clickDiscordLogin();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
      fireEvent.click(screen.getByRole('button', { name: '已完成授权，继续' }));
    });
    expect(screen.queryByText('已取消 Discord 登录')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '登录后点赞' })).toBeInTheDocument();
    expect(screen.getByText(/尚未取得登录状态/u)).toHaveAttribute('role', 'status');
    expect(screen.getByRole('button', { name: '已完成授权，继续' })).toBeEnabled();
    expect(submittedStarts).toHaveLength(1);
  });

  it.each([
    {
      name: '网络中断',
      sessionProbe: () => Promise.reject(new TypeError('offline')),
      expectedMessage: '暂时无法连接登录服务。请检查网络后再试。',
    },
    {
      name: '服务暂时不可用',
      sessionProbe: () => Promise.resolve(new Response(null, { status: 503 })),
      expectedMessage: '登录服务暂时不可用，请稍后再试。',
    },
    {
      name: '响应无法识别',
      sessionProbe: () => Promise.resolve(Response.json({ unexpected: true })),
      expectedMessage: '登录结果没有正确传回来。请刷新页面后再试。',
    },
  ])('preserves $name from session confirmation without a popup handle', async ({
    sessionProbe,
    expectedMessage,
  }) => {
    vi.useFakeTimers();
    pathname = '/embed/v52/characters/example';
    let sessionRequestCount = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) !== '/api/auth/session') {
        throw new Error(`Unexpected request ${String(input)}`);
      }
      sessionRequestCount += 1;
      if (sessionRequestCount === 1) return Response.json({ authenticated: false });
      return await sessionProbe();
    });

    try {
      renderProvider();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'require applause' }));
        await Promise.resolve();
      });
      await clickDiscordLogin();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_001);
      });

      expect(screen.getByText(expectedMessage)).toBeInTheDocument();
      expect(screen.queryByText('已取消 Discord 登录')).not.toBeInTheDocument();
      expect(screen.getByTestId('auth-status')).toHaveTextContent('error');
      expect(sessionRequestCount).toBe(2);
      expect(screen.getByRole('button', { name: '已完成授权，继续' })).toBeEnabled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not reopen the embed prompt when it is dismissed during auth completion', async () => {
    pathname = '/embed/v52/characters/example';
    let resolveBootstrap: ((response: Response) => void) | undefined;
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      if (String(input) === '/api/auth/session') {
        return Promise.resolve(Response.json({ authenticated: false }));
      }
      if (String(input) === '/api/auth/embed/bootstrap') {
        return new Promise<Response>((resolve) => {
          resolveBootstrap = resolve;
        });
      }
      return Promise.reject(new Error(`Unexpected request ${String(input)}`));
    });
    const popup = {
      closed: false,
      close: vi.fn(),
      focus: vi.fn(),
      location: { replace: vi.fn() },
    } as unknown as Window;
    vi.spyOn(window, 'open').mockReturnValue(popup);
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    await clickDiscordLogin();

    const message = new MessageEvent('message', {
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE,
        requestId: readDiscordStartRequest().requestId,
        ok: true,
        surface: 'embed',
        grant: 'g'.repeat(32),
      }),
      origin: window.location.origin,
    });
    Object.defineProperties(popup, {
      window: { value: popup },
      postMessage: { value: vi.fn() },
    });
    Object.defineProperty(message, 'source', { value: popup });
    await act(async () => {
      window.dispatchEvent(message);
      await Promise.resolve();
    });
    expect(resolveBootstrap).toBeDefined();

    await userEvent.click(screen.getByRole('button', { name: '关闭' }));
    expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();

    await act(async () => {
      resolveBootstrap?.(new Response(null, { status: 204 }));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();
  });

  it('finishes embed auth through the result channel without an opener callback', async () => {
    pathname = '/embed/v52/characters/example';
    const channel = mockAuthSessionChannel();
    const sessions = [
      { authenticated: false },
      AUTHENTICATED_SESSION,
    ];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') return Response.json(sessions.shift());
      if (String(input) === '/api/auth/embed/bootstrap') return new Response(null, { status: 204 });
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();

    try {
      await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
      await clickDiscordLogin();

      expect(submittedStarts).toHaveLength(1);
      const requestId = readDiscordStartRequest().requestId;
      expect(requestId).toMatch(/^[A-Za-z0-9_-]{16,64}$/u);
      if (!requestId) throw new Error('Expected an auth request id');

      await act(async () => {
        channel.emitResult(encodeAuthResultChannelMessage(requestId, {
          type: AUTH_POPUP_MESSAGE_TYPE,
        requestId: readDiscordStartRequest().requestId,
          ok: true,
          surface: 'embed',
          grant: 'g'.repeat(32),
        }));
        await Promise.resolve();
      });

      await waitFor(() => {
        expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();
      });
      expect(fetchMock).toHaveBeenCalledWith('/api/auth/embed/bootstrap', expect.objectContaining({
        method: 'POST',
        body: JSON.stringify(encodeEmbedBootstrapRequest({ grant: 'g'.repeat(32) })),
      }));
      expect(await screen.findByText('Discord 已连接')).toBeInTheDocument();
    } finally {
      channel.restore();
    }
  });

  it('finishes embed auth through Storage Access when popup channels are unavailable', async () => {
    pathname = '/embed/v52/characters/example';
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
    const sessions = [
      { authenticated: false },
      { authenticated: false },
      AUTHENTICATED_SESSION,
      AUTHENTICATED_SESSION,
    ];
    const fallbackAttempts: boolean[] = [];
    let primarySessionReady = false;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') {
        const session = sessions.shift();
        if (!session) throw new Error('Unexpected session request');
        primarySessionReady = session.authenticated;
        return Response.json(session);
      }
      if (String(input) === '/api/auth/embed/fallback') {
        fallbackAttempts.push(primarySessionReady);
        return new Response(null, { status: primarySessionReady ? 204 : 401 });
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'BroadcastChannel');
    Reflect.deleteProperty(globalThis, 'BroadcastChannel');
    renderProvider();

    try {
      await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
      await clickDiscordLogin();

        await waitFor(() => {
        expect(fetchMock.mock.calls.filter(([input]) => String(input) === '/api/auth/session'))
          .toHaveLength(2);
      });
      expect(fallbackAttempts).toEqual([]);

      // Session polling remains available when navigation does not return a handle
      // and neither opener nor BroadcastChannel can deliver the callback.
      await waitFor(() => {
        expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();
      }, { timeout: 4_000 });
      expect(fetchMock.mock.calls.filter(([input]) => String(input) === '/api/auth/session')).toHaveLength(4);
      expect(fetchMock.mock.calls.filter(([input, init]) => (
        String(input) === '/api/auth/embed/fallback'
        && init?.method === 'PUT'
      ))).toHaveLength(1);
      expect(fallbackAttempts).toEqual([true]);
      expect(fetchMock).not.toHaveBeenCalledWith('/api/auth/embed/bootstrap', expect.objectContaining({
        method: 'POST',
      }));
      expect(await screen.findByText('Discord 已连接')).toBeInTheDocument();
    } finally {
      if (previous) Object.defineProperty(globalThis, 'BroadcastChannel', previous);
      else Reflect.deleteProperty(globalThis, 'BroadcastChannel');
      fetchMock.mockRestore();
    }
  });

  it('resynchronizes the fallback after OAuth replaces an in-flight primary session', async () => {
    pathname = '/embed/applause';
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
    let resolveInitialSynchronization: ((response: Response) => void) | undefined;
    const initialSynchronization = new Promise<Response>((resolve) => {
      resolveInitialSynchronization = resolve;
    });
    let currentPrimary: 'old' | 'replacement' = 'old';
    let synchronizedFallback: 'old' | 'replacement' | undefined;
    let sessionRequestCount = 0;
    const synchronizedAccounts: Array<'old' | 'replacement'> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        sessionRequestCount += 1;
        if (sessionRequestCount === 1) return Response.json({ authenticated: false });
        return Response.json(
          currentPrimary === 'replacement'
            ? REPLACEMENT_AUTHENTICATED_SESSION
            : AUTHENTICATED_SESSION,
        );
      }
      if (url === '/api/auth/embed/fallback' && init?.method === 'PUT') {
        const capturedPrimary = currentPrimary;
        synchronizedAccounts.push(capturedPrimary);
        if (synchronizedAccounts.length === 1) {
          const response = await initialSynchronization;
          synchronizedFallback = capturedPrimary;
          return response;
        }
        synchronizedFallback = capturedPrimary;
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request ${url}`);
    });
    const popup = {
      closed: false,
      close: vi.fn(),
      focus: vi.fn(),
      location: { replace: vi.fn() },
    };
    vi.spyOn(window, 'open').mockReturnValue(popup as unknown as Window);
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    await clickDiscordLogin();
    await waitFor(() => {
      expect(synchronizedAccounts).toEqual(['old']);
    });

    currentPrimary = 'replacement';
    const message = new MessageEvent('message', {
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE,
        requestId: readDiscordStartRequest().requestId,
        ok: true,
        surface: 'embed',
      }),
      origin: window.location.origin,
    });
    Object.defineProperties(popup, {
      window: { value: popup },
      postMessage: { value: vi.fn() },
    });
    Object.defineProperty(message, 'source', { value: popup });
    await act(async () => {
      window.dispatchEvent(message);
      resolveInitialSynchronization?.(new Response(null, { status: 204 }));
      await initialSynchronization;
    });

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();
    });
    expect(synchronizedAccounts).toEqual(['old', 'replacement']);
    expect(synchronizedFallback).toBe('replacement');
    expect(screen.getByTestId('auth-status')).toHaveTextContent(/^authenticated$/u);
  });

  it('commits the session synchronized after primary changes between discovery and fallback sync', async () => {
    pathname = '/embed/applause';
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: vi.fn().mockResolvedValue(undefined),
    });
    let currentPrimary: 'old' | 'replacement' = 'old';
    let sessionRequestCount = 0;
    const synchronizedAccounts: Array<'old' | 'replacement'> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/auth/session') {
        sessionRequestCount += 1;
        if (sessionRequestCount === 1) return Response.json({ authenticated: false });
        const visibleSession = currentPrimary === 'old'
          ? AUTHENTICATED_SESSION
          : REPLACEMENT_AUTHENTICATED_SESSION;
        if (sessionRequestCount === 2) currentPrimary = 'replacement';
        return Response.json(visibleSession);
      }
      if (url === '/api/auth/embed/fallback' && init?.method === 'PUT') {
        synchronizedAccounts.push(currentPrimary);
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request ${url}`);
    });
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    await clickDiscordLogin();

    expect(await screen.findByText('Discord 已连接')).toBeInTheDocument();
    expect(synchronizedAccounts).toEqual(['replacement']);
    expect(screen.getByTestId('auth-session-key'))
      .toHaveTextContent(REPLACEMENT_AUTHENTICATED_SESSION.sessionKey);
  });

  it('keeps Safari third-party applause authenticated after adopting a primary session and reloading', async () => {
    pathname = '/embed/applause';
    let storageAccessGranted = false;
    const requestStorageAccess = vi.fn().mockImplementation(async () => {
      storageAccessGranted = true;
    });
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    let fallbackSynchronized = false;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input) === '/api/auth/session') {
        return Response.json(
          storageAccessGranted || fallbackSynchronized
            ? AUTHENTICATED_SESSION
            : { authenticated: false },
        );
      }
      if (String(input) === '/api/auth/embed/fallback') {
        expect(init?.method).toBe('PUT');
        fallbackSynchronized = true;
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    const firstPage = renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    await clickDiscordLogin();

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();
    });
    expect(submittedStarts).toHaveLength(1);
    expect(requestStorageAccess).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/embed/fallback', expect.objectContaining({
      method: 'PUT',
      credentials: 'include',
    }));
    expect(fetchMock).not.toHaveBeenCalledWith('/api/auth/embed/bootstrap', expect.objectContaining({
      method: 'POST',
    }));

    // WebKit resets active Storage Access on a top-level reload. The synced
    // partitioned fallback remains available to this third-party site.
    firstPage.unmount();
    storageAccessGranted = false;
    document.body.removeAttribute('data-auth-allowed');
    renderProvider();
    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));

    await waitFor(() => {
      expect(document.body).toHaveAttribute('data-auth-allowed', 'true');
    });
    expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();
    expect(requestStorageAccess).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls.filter(([input]) => String(input) === '/api/auth/embed/fallback'))
      .toHaveLength(1);
  });

  it('synchronizes a persisted embed fallback and revalidates the primary session on focus', async () => {
    pathname = '/embed/v52/characters/example';
    Object.defineProperty(document, 'hasStorageAccess', {
      configurable: true,
      value: vi.fn().mockResolvedValue(true),
    });
    const sessions = [
      AUTHENTICATED_SESSION,
      AUTHENTICATED_SESSION,
      { authenticated: false },
    ];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') return Response.json(sessions.shift());
      if (String(input) === '/api/auth/embed/fallback') {
        return new Response(null, { status: 204 });
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();

    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent(/^authenticated$/u);
    });
    act(() => window.dispatchEvent(new Event('focus')));
    await waitFor(() => {
      expect(screen.getByTestId('auth-status')).toHaveTextContent(/^unauthenticated$/u);
    });

    expect(fetchMock.mock.calls.filter(([input]) => String(input) === '/api/auth/embed/fallback'))
      .toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/embed/fallback', expect.objectContaining({
      method: 'PUT',
      credentials: 'include',
    }));
    expect(fetchMock.mock.calls.filter(([input]) => String(input) === '/api/auth/session'))
      .toHaveLength(3);
  });

  it('ignores an uncorrelated recovery error and lets the user close settings before starting a fresh consented attempt', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ authenticated: false }));
    const popup = { window: undefined as unknown, postMessage: vi.fn(), close: vi.fn() };
    popup.window = popup;
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
    await clickDiscordLogin();
    const previousRequestId = readDiscordStartRequest().requestId;
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', {
        // Invalid/expired OAuth state cannot prove a surface or request ID.
        data: encodeAuthResultMessage({ type: AUTH_POPUP_MESSAGE_TYPE, ok: false, error: 'failed' }),
        origin: window.location.origin,
        source: popup as unknown as Window,
      }));
    });

    expect(screen.getByRole('heading', { name: '设置' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '已完成授权，继续' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '关闭' }));
    await userEvent.click(screen.getByRole('button', { name: 'open settings' }));
    expect(await screen.findByRole('button', { name: '使用 Discord 登录' })).toBeDisabled();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    await clickDiscordLogin();
    expect(readDiscordStartRequest().requestId).not.toBe(previousRequestId);
    expect(submittedStarts).toHaveLength(2);
  });

  it('falls back to legacy redirect storage when current records are corrupt', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ authenticated: false }));
    window.sessionStorage.setItem(AUTH_PENDING_REDIRECT_STORAGE_KEY, '{');
    window.sessionStorage.setItem(AUTH_SESSION_STORAGE_RESULT_KEY, '{');
    window.sessionStorage.setItem(LEGACY_AUTH_PENDING_REDIRECT_STORAGE_KEY, JSON.stringify({
      surface: 'settings',
      returnTo: '/v52',
    }));
    window.sessionStorage.setItem(LEGACY_AUTH_SESSION_STORAGE_RESULT_KEY, JSON.stringify({
      type: LEGACY_AUTH_POPUP_MESSAGE_TYPE,
      ok: false,
      error: 'failed',
    }));

    renderProvider();

    expect(await screen.findByRole('alert')).toHaveTextContent('登录未能完成');
    expect(screen.getByRole('heading', { name: '设置' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: '使用 Discord 登录' })).toBeDisabled();
    expect(window.sessionStorage.getItem(AUTH_PENDING_REDIRECT_STORAGE_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(AUTH_SESSION_STORAGE_RESULT_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(LEGACY_AUTH_PENDING_REDIRECT_STORAGE_KEY)).toBeNull();
    expect(window.sessionStorage.getItem(LEGACY_AUTH_SESSION_STORAGE_RESULT_KEY)).toBeNull();
  });

  it('activates the real applause store before loading the settings quota', async () => {
    let activeStore: ApplauseStorePort | undefined;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') return Response.json(AUTHENTICATED_SESSION);
      if (String(input) === '/api/v1/characters/applause/quota') return quotaResponse(137);
      throw new Error(`Unexpected request ${String(input)}`);
    });

    try {
      renderProvider(null, (store) => { activeStore = store; });
      await userEvent.click(screen.getByRole('button', { name: 'open settings' }));

      expect(await screen.findByText('137', { exact: true })).toBeInTheDocument();
      expect(activeStore).toBeInstanceOf(ApplauseStore);
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/characters/applause/quota',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    } finally {
      await act(async () => {
        activeStore?.bindAuthSession(undefined);
        await Promise.resolve();
      });
    }
  });

  it('refreshes the settings quota when the same account signs in again', async () => {
    const channel = mockAuthSessionChannel();
    const secondSession = {
      ...AUTHENTICATED_SESSION,
      sessionKey: 'test_auth_session_key_5678',
    };
    const sessions = [AUTHENTICATED_SESSION, secondSession];
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      expect(String(input)).toBe('/api/auth/session');
      return Response.json(sessions.shift());
    });
    const store = new QuotaProbeStore();

    try {
      renderProvider(store);
      await userEvent.click(screen.getByRole('button', { name: 'open settings' }));

      expect(await screen.findByText('199', { exact: true })).toBeInTheDocument();
      expect(store.ensureQuota).toHaveBeenCalledTimes(1);

      await act(async () => {
        channel.emit({ schemaVersion: 1, type: 'session-changed' });
        await Promise.resolve();
      });

      expect(await screen.findByText('198', { exact: true })).toBeInTheDocument();
      expect(store.ensureQuota).toHaveBeenCalledTimes(2);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      channel.restore();
    }
  });

  it('offers a new consent-gated login when applause reports an expired embed session', async () => {
    pathname = '/embed/applause';
    window.history.replaceState(null, '', pathname);
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') {
        return Response.json(encodeAuthSessionResponse({ authenticated: false, reason: 'cookie-missing' }));
      }
      throw new Error(`Unexpected request ${String(input)}`);
    });
    const store = new InertApplauseStore();
    const bindAuthorization = vi.spyOn(store, 'bindAuthorization');
    renderProvider(store);

    act(() => {
      document.dispatchEvent(new CustomEvent(APPLAUSE_AUTH_REQUIRED_EVENT, {
        detail: { reason: 'expired' },
      }));
    });

    expect(await screen.findByRole('heading', { name: '登录已过期' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /使用 Discord 登录/u })).toBeDisabled();
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(bindAuthorization).toHaveBeenLastCalledWith();
  });

  it('checks auth only after an applause intent and opens the lightweight prompt', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ authenticated: false }),
    );
    renderProvider();
    expect(fetchMock).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    expect(await screen.findByRole('heading', { name: '登录后点赞' })).toBeInTheDocument();
    expect(document.body.dataset.authAllowed).toBe('false');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('closes the applause prompt when its iframe backdrop is clicked', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ authenticated: false }),
    );
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    expect(await screen.findByRole('heading', { name: '登录后点赞' })).toBeInTheDocument();

    const backdrop = document.querySelector<HTMLElement>('.c-dialog__overlay');
    await userEvent.click(backdrop!);

    expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();
  });

  it('keeps an unauthenticated long-press intent out of the applause store', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ authenticated: false }),
    );
    const storeFetch = vi.fn(() => new Promise<Response>(() => undefined));
    const store = new ApplauseStore({
      fetch: storeFetch as unknown as typeof fetch,
      wallNow: () => Date.parse('2026-07-10T12:00:00.000Z'),
      monoNow: () => 0,
      setTimeout: () => 1 as unknown as ReturnType<typeof setTimeout>,
      clearTimeout: () => undefined,
    });
    render(
      <ApplauseProvider store={store} enableLifecycle={false}>
        <AuthClientComposition>
          <ApplauseButton character={{ id: 2, name: '林若悠' }} />
        </AuthClientComposition>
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

  it('preserves a released touch short press across competing interactions while restoring a session', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-10T12:00:00.000Z'));
    const { resolveSession, store } = createPendingSessionApplauseStore();

    try {
      render(
        <ApplauseProvider store={store} enableLifecycle={false}>
          <AuthClientComposition>
            <ApplauseButton character={{ id: 2, name: '林若悠' }} />
          </AuthClientComposition>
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
      // Non-hover pointers must leave their target after pointerup. The
      // released short press remains committed while session discovery runs.
      fireEvent.pointerLeave(button, { pointerId: 1, pointerType: 'touch' });
      fireEvent.click(button);

      fireEvent.pointerDown(document.body, {
        button: 0,
        isPrimary: true,
        pointerId: 2,
        pointerType: 'touch',
      });
      act(() => claimApplauseLongPress('another-applause-control'));

      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(0);

      await act(async () => {
        resolveSession(Response.json(AUTHENTICATED_SESSION));
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(1);
      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .not.toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('still lets a competing control cancel an unreleased press during session restoration', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-10T12:00:00.000Z'));
    const { resolveSession, store } = createPendingSessionApplauseStore();

    try {
      render(
        <ApplauseProvider store={store} enableLifecycle={false}>
          <AuthClientComposition>
            <ApplauseButton character={{ id: 2, name: '林若悠' }} />
          </AuthClientComposition>
        </ApplauseProvider>,
      );
      const button = screen.getByRole('button', { name: '为 林若悠 点赞' });

      fireEvent.pointerDown(button, {
        button: 0,
        isPrimary: true,
        pointerId: 3,
        pointerType: 'touch',
      });
      act(() => claimApplauseLongPress('another-applause-control'));

      await act(async () => {
        resolveSession(Response.json(AUTHENTICATED_SESSION));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserves the first long press while lazily restoring an existing session', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-10T12:00:00.000Z'));
    const { resolveSession, store } = createPendingSessionApplauseStore();

    try {
      render(
        <ApplauseProvider store={store} enableLifecycle={false}>
          <AuthClientComposition>
            <ApplauseButton character={{ id: 2, name: '林若悠' }} />
          </AuthClientComposition>
        </ApplauseProvider>,
      );
      const button = screen.getByRole('button', { name: '为 林若悠 点赞' });

      fireEvent.pointerDown(button, {
        button: 0,
        isPrimary: true,
        pointerId: 2,
        pointerType: 'touch',
      });
      act(() => vi.advanceTimersByTime(400));

      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(0);

      await act(async () => {
        resolveSession(Response.json(AUTHENTICATED_SESSION));
        await vi.advanceTimersByTimeAsync(0);
      });

      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(1);
      expect(document.querySelector('[data-applause-count-popover-open="true"]'))
        .not.toBeNull();

      fireEvent.pointerUp(button, { pointerId: 2, pointerType: 'touch' });
      fireEvent.click(button);
      expect(store.getCharacterSnapshot(2).optimisticDelta).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('passively reuses an authenticated embed session before opening auth UI', async () => {
    pathname = '/embed/v52/characters/example';
    const requestStorageAccess = vi.fn(async () => undefined);
    Object.defineProperty(document, 'requestStorageAccess', {
      configurable: true,
      value: requestStorageAccess,
    });
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (String(input) === '/api/auth/session') return Response.json(AUTHENTICATED_SESSION);
      throw new Error(`Unexpected request ${String(input)}`);
    });
    renderProvider();

    await userEvent.click(screen.getByRole('button', { name: 'require applause' }));
    await waitFor(() => expect(document.body.dataset.authAllowed).toBe('true'));
    expect(requestStorageAccess).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/auth/embed/bootstrap',
      expect.anything(),
    );
    expect(screen.queryByRole('heading', { name: '登录后点赞' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '设置' })).not.toBeInTheDocument();
  });
});
