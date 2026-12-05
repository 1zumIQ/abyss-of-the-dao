import { fireEvent, within } from '@testing-library/react';
import { runInNewContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUTH_BROWSER_SCHEMA_VERSION,
  AUTH_RESULT_CHANNEL_NAME,
  AUTH_SESSION_STORAGE_RESULT_KEY,
  DAOYUAN_WIKI_LEGAL_VERSION,
  decodeAuthResultChannelMessage,
  decodeAuthResultMessage,
} from '@daoyuan/auth/contracts';
import { translate } from '@daoyuan/i18n/core';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import { callbackMessages } from './callback-messages';
import { createOAuthCallbackPages } from './callback-response';

const {
  createOAuthCallbackResponse,
  createOAuthRecoveryResponse,
  createOAuthStartErrorResponse,
  createOAuthUnconfirmedRelayResponse,
} = createOAuthCallbackPages({ 'Cache-Control': 'private, no-store' });
const t = (key: keyof typeof callbackMessages.en) => translate(callbackMessages, 'en', key);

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

const callbackFrames: HTMLIFrameElement[] = [];
afterEach(() => { callbackFrames.splice(0).forEach((frame) => frame.remove()); });

async function openCallbackPage(response: Response, options: {
  opener?: { document?: Document; closed: boolean; postMessage: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> };
  broadcastUnavailable?: boolean;
  canClose?: boolean;
} = {}) {
  const inert = new DOMParser().parseFromString(await response.text(), 'text/html');
  // Transport scripts execute only in the controlled VM, while role queries use a real document.
  for (const script of inert.querySelectorAll('script')) script.type = 'text/plain';
  const frame = document.createElement('iframe');
  document.body.append(frame);
  callbackFrames.push(frame);
  const page = frame.contentDocument!;
  page.open();
  page.write(`<!doctype html>${inert.documentElement.outerHTML}`);
  page.close();
  const timers: Array<() => void> = [];
  const broadcast = { name: '', postMessage: vi.fn(), close: vi.fn() };
  const browser = {
    opener: options.opener ?? null,
    closed: false,
    close: vi.fn(() => { browser.closed = options.canClose ?? false; }),
    location: { replace: vi.fn() },
    sessionStorage: { setItem: vi.fn() },
    setTimeout: (callback: () => void) => { timers.push(callback); },
  };
  const context = {
    document: page,
    window: browser,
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
  function runTimers() {
    while (timers.length > 0 && !browser.closed) timers.shift()!();
  }
  runTimers();
  return { page, browser, broadcast, runTimers };
}

describe('OAuth callback response', () => {
  it('keeps an expired-state failure visible until the user returns, preserving an uncorrelated stored error', async () => {
    const response = createOAuthRecoveryResponse(CONFIG);
    const { page, browser, runTimers } = await openCallbackPage(response);

    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    expect(page.documentElement.lang).toBe('en');
    expect(page.querySelector('p')?.textContent).toContain('sign in again');
    expect(browser.close).not.toHaveBeenCalled();
    expect(browser.location.replace).not.toHaveBeenCalled();
    const [key, value] = browser.sessionStorage.setItem.mock.calls[0]!;
    expect(key).toBe(AUTH_SESSION_STORAGE_RESULT_KEY);
    const encoded = JSON.parse(value);
    expect(decodeAuthResultMessage(encoded)).toMatchObject({ ok: false, error: 'failed' });
    expect(encoded.data).not.toHaveProperty('requestId');
    expect(encoded.data).not.toHaveProperty('surface');

    page.querySelector('button')!.click();
    expect(browser.close).toHaveBeenCalledOnce();
    expect(browser.location.replace).not.toHaveBeenCalled();
    runTimers();
    expect(browser.location.replace).toHaveBeenCalledWith('/');
  });

  it('keeps the actual uncorrelated recovery result visible with an opener, then closes only on explicit return', async () => {
    const openerDocument = new DOMParser().parseFromString('<html lang="zh"><body></body></html>', 'text/html');
    const opener = { document: openerDocument, closed: false, postMessage: vi.fn(), focus: vi.fn() };
    const response = createOAuthRecoveryResponse(CONFIG);
    const { page, browser, runTimers } = await openCallbackPage(response, { opener, canClose: true });
    const view = within(page.body);
    expect(page.documentElement.lang).toBe('zh');
    expect(view.getByRole('heading', { level: 1, name: '登录失败' })).toBeVisible();
    const language = view.getByRole('combobox', { name: '语言' });
    fireEvent.change(language, { target: { value: 'en' } });
    expect(view.getByRole('button', { name: 'Return' })).toBeVisible();
    fireEvent.change(language, { target: { value: 'zh' } });

    const [encoded, origin] = opener.postMessage.mock.calls[0]!;
    expect(origin).toBe(CONFIG.authOrigin);
    expect(decodeAuthResultMessage(encoded)).toMatchObject({ ok: false, error: 'failed' });
    expect(encoded.data).not.toHaveProperty('requestId');
    expect(encoded.data).not.toHaveProperty('surface');
    expect(browser.close).not.toHaveBeenCalled();
    expect(browser.location.replace).not.toHaveBeenCalled();
    expect(view.getByText(/重新登录/)).toBeVisible();

    view.getByRole('button', { name: '返回' }).click();
    expect(opener.focus).toHaveBeenCalledOnce();
    expect(browser.close).toHaveBeenCalledOnce();
    runTimers();
    expect(browser.location.replace).not.toHaveBeenCalled();
  });

  it('offers explicit recovery even if opener messaging is unavailable', async () => {
    const opener = {
      closed: false,
      postMessage: vi.fn(() => { throw new Error('Unavailable'); }),
      focus: vi.fn(),
    };
    const response = createOAuthRecoveryResponse(CONFIG);
    const { page, browser, runTimers } = await openCallbackPage(response, { opener });

    expect(browser.close).not.toHaveBeenCalled();
    expect(browser.location.replace).not.toHaveBeenCalled();
    page.querySelector('button')!.click();
    runTimers();
    expect(browser.location.replace).toHaveBeenCalledWith('/');
  });

  it('offers the shared return action from a rejected native form', async () => {
    const response = createOAuthStartErrorResponse(400);
    const { page, browser, runTimers } = await openCallbackPage(response);

    expect(response.status).toBe(400);
    expect(page.querySelector('p')?.textContent).toContain('sign in again');
    expect(browser.close).not.toHaveBeenCalled();
    expect(browser.location.replace).not.toHaveBeenCalled();
    page.querySelector('button')!.click();
    expect(browser.close).toHaveBeenCalledOnce();
    runTimers();
    expect(browser.location.replace).toHaveBeenCalledWith('/');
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
      expect(page.querySelector('p')?.textContent).toContain('Return to the original page');
      const button = [...page.querySelectorAll('button')].find((candidate) => candidate.textContent?.includes('Return'));
      expect(button).toBeDefined();
      button!.click();
      expect(browser.close).toHaveBeenCalledOnce();
    },
  );

  it('keeps a failed popup visible when both result transports are unavailable', async () => {
    const response = createOAuthCallbackResponse(CONFIG, POPUP_STATE, { ok: false, error: 'failed' });
    const { page, browser } = await openCallbackPage(response, { broadcastUnavailable: true });

    expect(response.status).toBe(400);
    expect(page.querySelector('h1')?.textContent).toContain('failed');
    expect(browser.close).not.toHaveBeenCalled();
    expect(page.querySelector('p')?.textContent).toContain('try again');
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

  it('keeps an unconfirmed relay outcome open in its popup without browser transport', async () => {
    const opener = { closed: false, postMessage: vi.fn(), focus: vi.fn() };
    const response = createOAuthUnconfirmedRelayResponse();
    const { page, browser, broadcast } = await openCallbackPage(response, { opener, canClose: true });

    expect(response.status).toBe(503);
    expect(within(page.body).getByRole('heading', { level: 1, name: t('unconfirmed') })).toBeVisible();
    expect(browser.close).not.toHaveBeenCalled();
    expect(opener.postMessage).not.toHaveBeenCalled();
    expect(broadcast.postMessage).not.toHaveBeenCalled();
  });

  it.each([
    { ok: true },
    { ok: false, error: 'cancelled' },
    { ok: false, error: 'failed' },
  ] as const)('renders an external completion page without browser transport (%j)', async (result) => {
    const response = createOAuthCallbackResponse(CONFIG, {
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      state: 'a'.repeat(32),
      verifier: 'v'.repeat(48),
      surface: 'embed',
      mode: 'external',
      returnTo: '/embed/v52/characters/example',
      attemptId: 'b'.repeat(32),
    }, result);
    const { page, browser, broadcast } = await openCallbackPage(response);

    expect(response.status).toBe(result.ok ? 200 : 400);
    expect(page.querySelector('p')?.textContent).toContain('Return to the original page');
    expect(browser.close).not.toHaveBeenCalled();
    expect(browser.sessionStorage.setItem).not.toHaveBeenCalled();
    expect(broadcast.postMessage).not.toHaveBeenCalled();
  });
});
