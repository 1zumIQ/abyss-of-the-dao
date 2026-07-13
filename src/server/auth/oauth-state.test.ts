import { createHash } from 'node:crypto';
import type { DiscordOAuthRuntimeConfig } from './config';
import {
  createOAuthState,
  createPkcePair,
  decryptOAuthState,
  normalizeAuthReturnTo,
  oauthStateCookieName,
} from './oauth-state';

const NOW = new Date('2026-07-13T08:00:00.000Z');

const config: DiscordOAuthRuntimeConfig = {
  environment: 'development',
  sessionSecret: Buffer.alloc(32, 3),
  accountHmacSecret: Buffer.alloc(32, 7),
  primaryCookieName: 'daoyuan-session-development',
  embedCookieName: 'daoyuan-embed-session-development',
  oauthCookiePrefix: 'daoyuan-oauth-development-',
  secureCookies: false,
  authOrigin: 'http://127.0.0.1:3000',
  clientId: '123456789012345678',
  clientSecret: 'secret',
  callbackUrl: 'http://127.0.0.1:3000/api/auth/discord/callback',
};

describe('OAuth state and PKCE', () => {
  it('creates an S256 PKCE pair and an encrypted one-time state contract', async () => {
    const pkce = createPkcePair();
    expect(pkce.verifier).toMatch(/^[A-Za-z0-9_-]{43,128}$/u);
    expect(pkce.challenge).toBe(createHash('sha256').update(pkce.verifier, 'ascii').digest('base64url'));
    const created = await createOAuthState({
      verifier: pkce.verifier,
      surface: 'embed',
      mode: 'popup',
      returnTo: '/embed/v52/characters/example?x=1',
      requestId: 'a'.repeat(32),
    }, config, NOW);
    expect(created.token).not.toContain(pkce.verifier);
    expect(oauthStateCookieName(config, created.value.state)).toMatch(/^daoyuan-oauth-development-/u);
    await expect(decryptOAuthState(created.token, config, NOW)).resolves.toEqual(created.value);
    await expect(decryptOAuthState(
      created.token,
      config,
      new Date(NOW.getTime() + 11 * 60 * 1000),
    )).rejects.toThrow();
  });

  it.each([
    ['/', '/'],
    ['/v52?x=1#part', '/v52?x=1#part'],
    ['//evil.example', null],
    ['https://evil.example', null],
    ['/\\evil', null],
    ['', null],
  ])('normalizes returnTo %p', (input, expected) => {
    expect(normalizeAuthReturnTo(input, config.authOrigin)).toBe(expected);
  });
});
