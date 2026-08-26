import { describe, expect, it } from 'vitest';
import {
  AUTH_BROWSER_SCHEMA_VERSION,
  AUTH_RESULT_CHANNEL_NAME,
  AUTH_SESSION_STORAGE_RESULT_KEY,
  DAOYUAN_WIKI_LEGAL_VERSION,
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

describe('OAuth callback recovery response', () => {
  it('returns an HTML recovery page that can notify a popup or return safely home', async () => {
    const response = createOAuthRecoveryResponse(CONFIG);
    const html = await response.text();

    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(html).toContain('认证状态已失效，正在返回原页面。');
    expect(html).toContain('window.opener.postMessage');
    expect(html).toContain(AUTH_SESSION_STORAGE_RESULT_KEY);
    expect(html).toContain("new URL('/', targetOrigin)");
    expect(html).not.toContain('JSON.parse');
    expect(html).toContain(`"schemaVersion":${AUTH_BROWSER_SCHEMA_VERSION}`);
    expect(html).not.toContain('INVALID_OAUTH_RESPONSE');
  });

  it('closes embed popups so Storage Access polling can recover without a result channel', async () => {
    const response = createOAuthCallbackResponse(CONFIG, {
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      state: 'a'.repeat(32),
      verifier: 'v'.repeat(48),
      surface: 'embed',
      mode: 'popup',
      returnTo: '/embed/v52/characters/example',
      requestId: 'b'.repeat(32),
    }, { ok: true, grant: 'g'.repeat(32) });
    const html = await response.text();

    expect(html).toContain('new BroadcastChannel');
    expect(html).toContain(AUTH_RESULT_CHANNEL_NAME);
    expect(html).toContain(`"schemaVersion":${AUTH_BROWSER_SCHEMA_VERSION}`);
    expect(html).toContain('b'.repeat(32));
    expect(html).toContain('setTimeout(() => channel.close(), 150)');
    expect(html).toContain('const closeForSessionFallback = true');
    expect(html).toContain('if (delivered || closeForSessionFallback)');
    expect(html).toContain('setTimeout(() => window.close(), 150)');
    expect(html).toContain('window.close()');
  });

  it('keeps main-site popup results visible when no return channel succeeds', async () => {
    const response = createOAuthCallbackResponse(CONFIG, {
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      state: 'a'.repeat(32),
      verifier: 'v'.repeat(48),
      surface: 'settings',
      mode: 'popup',
      returnTo: '/v52',
      requestId: 'b'.repeat(32),
    }, { ok: false, error: 'failed' });
    const html = await response.text();

    expect(html).toContain('const closeForSessionFallback = false');
    expect(html).toContain('if (delivered || closeForSessionFallback)');
  });

  it('renders an external completion page without opener or browser storage transport', async () => {
    const response = createOAuthCallbackResponse(CONFIG, {
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      state: 'a'.repeat(32),
      verifier: 'v'.repeat(48),
      surface: 'embed',
      mode: 'external',
      returnTo: '/embed/v52/characters/example',
      attemptId: 'b'.repeat(32),
    }, { ok: true });
    const html = await response.text();

    expect(response.status).toBe(200);
    expect(html).toContain('Discord 已连接，请返回 TauriTavern；当前页面可以关闭。');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('window.opener');
    expect(html).not.toContain('BroadcastChannel');
    expect(html).not.toContain('sessionStorage');
    expect(html).not.toContain('b'.repeat(32));
    expect(response.headers.get('content-security-policy')).not.toContain('script-src');
  });
});
