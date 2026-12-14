import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { EncryptJWT, jwtDecrypt } from 'jose';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import {
  AUTH_RETURN_TO_MAX_CHARS,
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  encodeBoundDpopAttempt,
} from '@daoyuan/auth/contracts';
import {
  OAUTH_STATE_AUDIENCE,
  OAUTH_STATE_SCHEMA_VERSION,
  createOAuthState,
  createPkcePair,
  decryptOAuthState,
  normalizeAuthReturnTo,
  oauthStateCookieName,
} from './oauth-state';
import { runPromise } from '@daoyuan/effect-kit/run';

const LEGACY_OAUTH_STATE_AUDIENCE = 'daoyuan-discord-oauth-state:v1';

const NOW = new Date('2026-07-13T08:00:00.000Z');

const config: DiscordOAuthRuntimeConfig = {
  environment: 'development',
  sessionSecret: Buffer.alloc(32, 3),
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
    const created = await runPromise(createOAuthState({
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      verifier: pkce.verifier,
      surface: 'embed',
      mode: 'popup',
      returnTo: '/embed/v52/characters/example?x=1',
      requestId: 'a'.repeat(32),
    }, config, NOW));
    expect(created.token).not.toContain(pkce.verifier);
    expect(oauthStateCookieName(config, created.value.state)).toMatch(/^daoyuan-oauth-development-/u);
    const { payload } = await jwtDecrypt(created.token, new Uint8Array(config.sessionSecret), {
      issuer: 'daoyuan:development',
      audience: OAUTH_STATE_AUDIENCE,
      currentDate: NOW,
    });
    expect(payload).toMatchObject({
      aud: OAUTH_STATE_AUDIENCE,
      schemaVersion: OAUTH_STATE_SCHEMA_VERSION,
      data: created.value,
    });
    expect(payload).not.toHaveProperty('state');
    await expect(runPromise(decryptOAuthState(created.token, config, NOW))).resolves.toEqual(created.value);
    await expect(runPromise(decryptOAuthState(
      created.token,
      config,
      new Date(NOW.getTime() + 11 * 60 * 1000),
    ))).rejects.toThrow();
  });

  it('rejects a legacy flat state without current legal consent', async () => {
    const issuedAt = Math.floor(NOW.getTime() / 1000);
    const legacy = {
      state: 's'.repeat(32),
      verifier: 'v'.repeat(48),
      surface: 'settings' as const,
      mode: 'redirect' as const,
      returnTo: '/v52?tab=settings',
    };
    const token = await new EncryptJWT(legacy)
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'daoyuan-oauth-state+jwe' })
      .setIssuer('daoyuan:development')
      .setAudience(LEGACY_OAUTH_STATE_AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + 10 * 60)
      .encrypt(new Uint8Array(config.sessionSecret));

    await expect(runPromise(decryptOAuthState(token, config, NOW))).rejects.toThrow();
  });

  it('rejects an older versioned state without current legal consent', async () => {
    const issuedAt = Math.floor(NOW.getTime() / 1000);
    const legacy = {
      state: 's'.repeat(32),
      verifier: 'v'.repeat(48),
      surface: 'embed' as const,
      mode: 'popup' as const,
      returnTo: '/embed/applause',
      requestId: 'r'.repeat(32),
    };
    const token = await new EncryptJWT({ schemaVersion: 2, data: legacy })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'daoyuan-oauth-state+jwe' })
      .setIssuer('daoyuan:development')
      .setAudience(OAUTH_STATE_AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + 10 * 60)
      .encrypt(new Uint8Array(config.sessionSecret));

    await expect(runPromise(decryptOAuthState(token, config, NOW))).rejects.toThrow();
  });

  it('writes an external state without a popup channel or poll secret', async () => {
    const created = await runPromise(createOAuthState({
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      verifier: 'v'.repeat(48),
      surface: 'embed',
      mode: 'external',
      returnTo: '/workshop/configurations?tavernSurface=1',
      attemptId: 'a'.repeat(32),
    }, config, NOW));
    const { payload } = await jwtDecrypt(created.token, new Uint8Array(config.sessionSecret), {
      issuer: 'daoyuan:development',
      audience: OAUTH_STATE_AUDIENCE,
      currentDate: NOW,
    });

    expect(payload).toMatchObject({
      schemaVersion: OAUTH_STATE_SCHEMA_VERSION,
      data: {
        mode: 'external',
        surface: 'embed',
        returnTo: '/workshop/configurations?tavernSurface=1',
        attemptId: 'a'.repeat(32),
      },
    });
    expect(JSON.stringify(payload)).not.toContain('requestId');
    expect(JSON.stringify(payload)).not.toContain('pollSecret');
    await expect(runPromise(decryptOAuthState(created.token, config, NOW))).resolves.toEqual(created.value);
  });

  it('binds DPoP OAuth state to the same versioned attempt without a poll secret', async () => {
    const attempt = encodeBoundDpopAttempt({
      attemptId: 'a'.repeat(32),
      consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      jkt: 'j'.repeat(43),
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    const created = await runPromise(createOAuthState({
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      verifier: 'v'.repeat(48),
      surface: 'embed',
      mode: 'dpop',
      returnTo: '/embed/applause',
      attempt,
    }, config, NOW));
    const { payload } = await jwtDecrypt(created.token, new Uint8Array(config.sessionSecret), {
      issuer: 'daoyuan:development',
      audience: OAUTH_STATE_AUDIENCE,
      currentDate: NOW,
    });

    expect(payload).toMatchObject({
      schemaVersion: OAUTH_STATE_SCHEMA_VERSION,
      data: {
        mode: 'dpop',
        surface: 'embed',
        returnTo: '/embed/applause',
        attempt,
      },
    });
    expect(JSON.stringify(payload)).not.toContain('pollSecret');
    expect(JSON.stringify(payload)).not.toContain('scope');
    expect(JSON.stringify(payload)).not.toContain('audience');
    await expect(runPromise(decryptOAuthState(created.token, config, NOW))).resolves.toEqual(created.value);
  });

  it('rejects a future envelope version around otherwise valid current state', async () => {
    const current = await runPromise(createOAuthState({
      verifier: 'v'.repeat(48),
      surface: 'settings',
      mode: 'redirect',
      returnTo: '/v52',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    }, config, NOW));
    const issuedAt = Math.floor(NOW.getTime() / 1000);
    const token = await new EncryptJWT({
      schemaVersion: OAUTH_STATE_SCHEMA_VERSION + 1,
      data: current.value,
    })
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM', typ: 'daoyuan-oauth-state+jwe' })
      .setIssuer('daoyuan:development')
      .setAudience(OAUTH_STATE_AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + 10 * 60)
      .encrypt(new Uint8Array(config.sessionSecret));

    await expect(runPromise(decryptOAuthState(current.token, config, NOW))).resolves.toEqual(current.value);
    await expect(runPromise(decryptOAuthState(token, config, NOW))).rejects.toThrow();
  });

  it.each([
    ['/', '/'],
    ['/v52?x=1#part', '/v52?x=1#part'],
    ['//evil.example', null],
    ['https://evil.example', null],
    ['/\\evil', null],
    [`/${'a'.repeat(AUTH_RETURN_TO_MAX_CHARS)}`, null],
    ['', null],
  ])('normalizes returnTo %p', (input, expected) => {
    expect(normalizeAuthReturnTo(input, config.authOrigin)).toBe(expected);
  });
});
