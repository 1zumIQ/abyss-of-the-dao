import { describe, expect, it } from 'vitest';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import { readOAuthCallbackContext } from './callback-request';
import { createOAuthState, oauthStateCookieName } from './oauth-state';
import { runPromise } from '@daoyuan/effect-kit/run';

const CONFIG: DiscordOAuthRuntimeConfig = {
  environment: 'development',
  sessionSecret: new Uint8Array(32).fill(7),
  primaryCookieName: 'daoyuan-session-development',
  embedCookieName: 'daoyuan-embed-session-development',
  oauthCookiePrefix: 'daoyuan-oauth-development-',
  secureCookies: false,
  authOrigin: 'http://127.0.0.1:3000',
  clientId: '1234',
  clientSecret: 'secret',
  callbackUrl: 'http://127.0.0.1:3000/api/auth/discord/callback',
};

describe('OAuth callback context', () => {
  it('restores a server-validated state while tolerating extension parameters', async () => {
    const oauth = await runPromise(createOAuthState({
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      surface: 'settings',
      mode: 'redirect',
      returnTo: '/v52',
      verifier: 'v'.repeat(48),
    }, CONFIG));
    const url = new URL(CONFIG.callbackUrl);
    url.searchParams.set('code', 'discord-code');
    url.searchParams.set('state', oauth.value.state);
    url.searchParams.set('iss', 'https://discord.com');
    const cookieName = oauthStateCookieName(CONFIG, oauth.value.state);
    const request = new Request(url, {
      headers: { Cookie: `${cookieName}=${oauth.token}` },
    });

    const context = await runPromise(readOAuthCallbackContext(request, CONFIG));

    expect(context).toMatchObject({
      cookieName,
      query: { kind: 'success', state: oauth.value.state, code: 'discord-code' },
      state: {
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
        surface: 'settings',
        mode: 'redirect',
        returnTo: '/v52',
      },
    });
  });

  it('refuses to recover callback context without the state-bound cookie', async () => {
    const request = new Request(
      `${CONFIG.callbackUrl}?code=discord-code&state=state_12345678901234567890123456789012`,
    );

    await expect(runPromise(readOAuthCallbackContext(request, CONFIG))).resolves.toBeNull();
  });
});
