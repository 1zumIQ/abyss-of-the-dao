import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import {
  AUTH_BROWSER_SCHEMA_VERSION,
  AUTH_RESULT_CHANNEL_NAME,
  AUTH_SESSION_STORAGE_RESULT_KEY,
  DAOYUAN_WIKI_LEGAL_VERSION,
  decodeAuthResultChannelMessage,
  decodeAuthResultMessage,
} from '@daoyuan/auth/contracts';
import type { DiscordOAuthRuntimeConfig } from '@/modules/auth/config';
import { createOAuthCallbackResponse, createOAuthRecoveryResponse } from './callback-response';

const CONFIG: DiscordOAuthRuntimeConfig = {
  environment: 'development',
  sessionSecret: new Uint8Array(32),
  primaryCookieName: 'daoyuan-session-development',
  embedCookieName: 'daoyuan-embed-session-development',
  oauthCookiePrefix: 'daoyuan-oauth-development-',
  secureCookies: false,
  authOrigin: 'http://127.0.0.1:3000',
  clientId: '1234',
  clientSecret: 'secret',
  callbackUrl: 'http://127.0.0.1:3000/api/auth/discord/callback',
};

const POPUP_STATE = {
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
  state: 'a'.repeat(32),
  verifier: 'v'.repeat(48),
  surface: 'embed' as const,
  mode: 'popup' as const,
  returnTo: '/embed/v52/characters/example',
  requestId: 'b'.repeat(32),
};

async function openCallbackPage(response: Response, options: {
  opener?: { closed: boolean; postMessage: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> };
  broadcastUnavailable?: boolean;
} = {}) {
  const page = new DOMParser().parseFromString(await response.text(), 'text/html');
  const timers: Array<() => void> = [];
  const broadcast = { name: '', postMessage: vi.fn(), close: vi.fn() };
  const browser = {
    opener: options.opener ?? null,
    close: vi.fn(),
    location: { replace: vi.fn() },
    history: { back: vi.fn() },
    sessionStorage: { setItem: vi.fn() },
    setTimeout: (callback: () => void) => { timers.push(callback); },
  };
  const context = {
    document: page,
    window: browser,
    URL,
    BroadcastChannel: class {
      constructor(name: string) {
        if (options.broadcastUnavailable) throw new Error('Unavailable');
        broadcast.name = name;
      }
      postMessage = broadcast.postMessage;
      close = broadcast.close;
    },
  };
  for (const script of page.querySelectorAll('script')) {
    runInNewContext(script.textContent ?? '', context);
  }
  for (const callback of timers) callback();
  return { page, browser, broadcast };
}

describe('OAuth callback response', () => {
  it('returns an expired-state failure safely home when no opener is available', async () => {
    const response = createOAuthRecoveryResponse(CONFIG);
    const { page, browser } = await openCallbackPage(response);

    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(page.querySelector('p')?.textContent).toContain('认证状态已失效');
    expect(browser.location.replace).toHaveBeenCalledWith(`${CONFIG.authOrigin}/`);
    const [key, value] = browser.sessionStorage.setItem.mock.calls[0]!;
    expect(key).toBe(AUTH_SESSION_STORAGE_RESULT_KEY);
    expect(decodeAuthResultMessage(JSON.parse(value))).toMatchObject({ ok: false, error: 'failed' });
  });

  it('sends the verified request ID while leaving an embed popup open for session confirmation', async () => {
    const opener = { closed: false, postMessage: vi.fn(), focus: vi.fn() };
    const response = createOAuthCallbackResponse(CONFIG, POPUP_STATE, { ok: true, grant: 'g'.repeat(32) });
    const { browser, broadcast } = await openCallbackPage(response, { opener });

    const [message, origin] = opener.postMessage.mock.calls[0]!;
    expect(origin).toBe(CONFIG.authOrigin);
    expect(message.schemaVersion).toBe(AUTH_BROWSER_SCHEMA_VERSION);
    expect(decodeAuthResultMessage(message)).toMatchObject({
      ok: true,
      surface: 'embed',
      requestId: POPUP_STATE.requestId,
      grant: 'g'.repeat(32),
    });
    expect(broadcast.postMessage).not.toHaveBeenCalled();
    expect(browser.close).not.toHaveBeenCalled();
  });

  it('preserves main-site popup closing after opener delivery', async () => {
    const opener = { closed: false, postMessage: vi.fn(), focus: vi.fn() };
    const response = createOAuthCallbackResponse(CONFIG, {
      ...POPUP_STATE, surface: 'settings',
    }, { ok: true });
    const { browser } = await openCallbackPage(response, { opener });

    expect(opener.postMessage).toHaveBeenCalledOnce();
    expect(browser.close).toHaveBeenCalledOnce();
  });

  it.each(['embed', 'settings'] as const)(
    'keeps a no-opener %s completion open even when BroadcastChannel posting succeeds',
    async (surface) => {
      const response = createOAuthCallbackResponse(CONFIG, { ...POPUP_STATE, surface }, { ok: true });
      const { page, browser, broadcast } = await openCallbackPage(response);

      expect(broadcast.name).toBe(AUTH_RESULT_CHANNEL_NAME);
      expect(decodeAuthResultChannelMessage(broadcast.postMessage.mock.calls[0]![0])).toMatchObject({
        requestId: POPUP_STATE.requestId,
        message: { requestId: POPUP_STATE.requestId, surface, ok: true },
      });
      expect(broadcast.close).toHaveBeenCalledOnce();
      expect(browser.close).not.toHaveBeenCalled();
      expect(page.querySelector('p')?.textContent).toContain('返回原页面');
      const button = [...page.querySelectorAll('button')].find((candidate) => candidate.textContent?.includes('返回'));
      expect(button).toBeDefined();
      button!.click();
      expect(browser.close).toHaveBeenCalledOnce();
    },
  );

  it('keeps a failed popup visible when both result transports are unavailable', async () => {
    const response = createOAuthCallbackResponse(CONFIG, POPUP_STATE, { ok: false, error: 'failed' });
    const { page, browser } = await openCallbackPage(response, { broadcastUnavailable: true });

    expect(response.status).toBe(400);
    expect(page.querySelector('h1')?.textContent).toContain('失败');
    expect(browser.close).not.toHaveBeenCalled();
    expect(page.querySelector('p')?.textContent).toContain('重试');
  });

  it('retains redirect result storage and the verified return destination', async () => {
    const response = createOAuthCallbackResponse(CONFIG, {
      ...POPUP_STATE, mode: 'redirect', surface: 'settings', returnTo: '/v52?settings=1',
    }, { ok: true });
    const { browser } = await openCallbackPage(response);

    expect(browser.location.replace).toHaveBeenCalledWith('/v52?settings=1');
    const [key, value] = browser.sessionStorage.setItem.mock.calls[0]!;
    expect(key).toBe(AUTH_SESSION_STORAGE_RESULT_KEY);
    expect(decodeAuthResultMessage(JSON.parse(value))).toMatchObject({ ok: true, surface: 'settings' });
  });

  it('renders an external completion page without browser transport', async () => {
    const response = createOAuthCallbackResponse(CONFIG, {
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      state: 'a'.repeat(32),
      verifier: 'v'.repeat(48),
      surface: 'embed',
      mode: 'external',
      returnTo: '/embed/v52/characters/example',
      attemptId: 'b'.repeat(32),
    }, { ok: true });
    const { page, browser, broadcast } = await openCallbackPage(response);

    expect(response.status).toBe(200);
    expect(page.querySelector('p')?.textContent).toContain('请返回 TauriTavern');
    expect(browser.close).not.toHaveBeenCalled();
    expect(browser.sessionStorage.setItem).not.toHaveBeenCalled();
    expect(broadcast.postMessage).not.toHaveBeenCalled();
    expect(response.headers.get('content-security-policy')).not.toContain('script-src');
  });
});
