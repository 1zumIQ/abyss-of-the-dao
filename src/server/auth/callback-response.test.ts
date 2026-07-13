import { AUTH_PENDING_REDIRECT_STORAGE_KEY, AUTH_SESSION_STORAGE_RESULT_KEY } from '../../auth/contracts';
import type { DiscordOAuthRuntimeConfig } from './config';
import { createOAuthCallbackResponse, createOAuthRecoveryResponse } from './callback-response';

const CONFIG: DiscordOAuthRuntimeConfig = {
  environment: 'development',
  sessionSecret: new Uint8Array(32),
  accountHmacSecret: new Uint8Array(32),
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
  it('returns an HTML recovery page that can notify a popup or restore a redirect', async () => {
    const response = createOAuthRecoveryResponse(CONFIG);
    const html = await response.text();

    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(html).toContain('认证状态已失效，正在返回原页面。');
    expect(html).toContain('window.opener.postMessage');
    expect(html).toContain(AUTH_SESSION_STORAGE_RESULT_KEY);
    expect(html).toContain(AUTH_PENDING_REDIRECT_STORAGE_KEY);
    expect(html).not.toContain('INVALID_OAUTH_RESPONSE');
  });

  it('closes embed popups so Storage Access polling can recover without a result channel', async () => {
    const response = createOAuthCallbackResponse(CONFIG, {
      state: 'a'.repeat(32),
      verifier: 'v'.repeat(48),
      surface: 'embed',
      mode: 'popup',
      returnTo: '/embed/v52/characters/example',
      requestId: 'b'.repeat(32),
    }, { ok: true, grant: 'g'.repeat(32) });
    const html = await response.text();

    expect(html).toContain('new BroadcastChannel');
    expect(html).toContain('daoyuan:auth-result-channel:v1');
    expect(html).toContain('b'.repeat(32));
    expect(html).toContain('setTimeout(() => channel.close(), 150)');
    expect(html).toContain('const closeForSessionFallback = true');
    expect(html).toContain('if (delivered || closeForSessionFallback)');
    expect(html).toContain('setTimeout(() => window.close(), 150)');
    expect(html).toContain('window.close()');
  });

  it('keeps main-site popup results visible when no return channel succeeds', async () => {
    const response = createOAuthCallbackResponse(CONFIG, {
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
});
