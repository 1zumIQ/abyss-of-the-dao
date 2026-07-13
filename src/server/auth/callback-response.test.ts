import { AUTH_PENDING_REDIRECT_STORAGE_KEY, AUTH_SESSION_STORAGE_RESULT_KEY } from '../../auth/contracts';
import type { DiscordOAuthRuntimeConfig } from './config';
import { createOAuthRecoveryResponse } from './callback-response';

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
});
