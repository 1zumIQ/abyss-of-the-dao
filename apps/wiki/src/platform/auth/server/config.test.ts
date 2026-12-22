import { describe, expect, it } from 'vitest';
import {
  AuthConfigError,
  readAuthSessionRuntimeConfig,
  readDpopConsumerRuntimeConfig,
  readDiscordOAuthRuntimeConfig,
} from './config';

const SESSION_SECRET = Buffer.alloc(32, 3).toString('base64');

function baseEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    DAOYUAN_ENVIRONMENT: 'development',
    DAOYUAN_AUTH_SESSION_SECRET: SESSION_SECRET,
    DAOYUAN_AUTH_ORIGIN: 'http://127.0.0.1:3000',
    DAOYUAN_DISCORD_CLIENT_ID: '123456789012345678',
    DAOYUAN_DISCORD_CLIENT_SECRET: 'discord-secret',
    ...overrides,
  };
}

describe('authentication runtime config', () => {
  it('uses isolated secure cookie names outside development', () => {
    const config = readDiscordOAuthRuntimeConfig(baseEnv({
      DAOYUAN_ENVIRONMENT: 'production',
      DAOYUAN_AUTH_ORIGIN: 'https://daoyuan.mayuworld.com',
    }));
    expect(config).toMatchObject({
      environment: 'production',
      authOrigin: 'https://daoyuan.mayuworld.com',
      callbackUrl: 'https://daoyuan.mayuworld.com/api/auth/discord/callback',
      primaryCookieName: '__Host-daoyuan-session',
      embedCookieName: '__Host-daoyuan-embed-session',
      secureCookies: true,
    });
  });

  it('does not expose a residual automation bypass secret in the Preview callback', () => {
    const config = readDiscordOAuthRuntimeConfig(baseEnv({
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_AUTH_ORIGIN: 'https://preview.example.com',
      VERCEL_AUTOMATION_BYPASS_SECRET: 'preview-secret',
    }));
    expect(config.callbackUrl).toBe('https://preview.example.com/api/auth/discord/callback');
  });

  it('derives a bare callback URL from the local origin', () => {
    const config = readDiscordOAuthRuntimeConfig(baseEnv());
    expect(config.callbackUrl).toBe('http://127.0.0.1:3000/api/auth/discord/callback');
  });

  it('uses explicit loopback development cookies without Secure', () => {
    expect(readAuthSessionRuntimeConfig(baseEnv())).toMatchObject({
      environment: 'development',
      primaryCookieName: 'daoyuan-session-development',
      embedCookieName: 'daoyuan-embed-session-development',
      secureCookies: false,
    });
  });

  it('scopes DPoP resource config to the session and canonical public origin', () => {
    expect(readDpopConsumerRuntimeConfig(baseEnv({
      DAOYUAN_DISCORD_CLIENT_ID: undefined,
      DAOYUAN_DISCORD_CLIENT_SECRET: undefined,
    }))).toMatchObject({
      environment: 'development',
      authOrigin: 'http://127.0.0.1:3000',
      primaryCookieName: 'daoyuan-session-development',
    });
  });

  it('does not read or require the Applause account HMAC secret', () => {
    expect(readAuthSessionRuntimeConfig(baseEnv({ CONSUMER_SUBJECT_HMAC_SECRET: undefined }))).toMatchObject({
      environment: 'development',
      primaryCookieName: 'daoyuan-session-development',
    });
    expect(readDiscordOAuthRuntimeConfig(baseEnv({ CONSUMER_SUBJECT_HMAC_SECRET: 'not-base64' }))).toMatchObject({
      clientId: '123456789012345678',
    });
  });

  it.each([
    { DAOYUAN_AUTH_ORIGIN: 'https://daoyuan.mayuworld.com/path' },
    { DAOYUAN_ENVIRONMENT: 'production', DAOYUAN_AUTH_ORIGIN: 'http://127.0.0.1:3000' },
  ])('fails DPoP resource config closed for an invalid public origin %#', (override) => {
    expect(() => readDpopConsumerRuntimeConfig(baseEnv({
      ...override,
      DAOYUAN_DISCORD_CLIENT_ID: undefined,
      DAOYUAN_DISCORD_CLIENT_SECRET: undefined,
    }))).toThrow(AuthConfigError);
  });

  it.each([
    { DAOYUAN_AUTH_ORIGIN: 'https://daoyuan.mayuworld.com/path' },
    { DAOYUAN_AUTH_ORIGIN: 'https://user@daoyuan.mayuworld.com' },
    { DAOYUAN_ENVIRONMENT: 'production', DAOYUAN_AUTH_ORIGIN: 'http://127.0.0.1:3000' },
    { DAOYUAN_AUTH_SESSION_SECRET: Buffer.alloc(31).toString('base64') },
    { DAOYUAN_AUTH_SESSION_SECRET: Buffer.alloc(33).toString('base64') },
    { DAOYUAN_DISCORD_CLIENT_ID: 'client' },
    { DAOYUAN_DISCORD_CLIENT_SECRET: '' },
  ])('fails closed for invalid config %#', (override) => {
    expect(() => readDiscordOAuthRuntimeConfig(baseEnv(override))).toThrow(AuthConfigError);
  });
});
