import { describe, expect, it } from 'vitest';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { AuthConfigError, readAuthSessionRuntimeConfig } from '../config';
import { readAuthPrincipal } from '.';

const SESSION_SECRET = Buffer.alloc(32, 3).toString('base64');
const ENV = {
  DAOYUAN_ENVIRONMENT: 'development',
  DAOYUAN_AUTH_SESSION_SECRET: SESSION_SECRET,
};

describe('server-only Auth principal', () => {
  it('returns only the stable provider and subject identity', async () => {
    const config = readAuthSessionRuntimeConfig(ENV);
    const created = await createDiscordSessionToken({
      id: '123456789012345678',
      username: 'dao_user',
      displayName: '道友',
      avatarHash: 'a_abcdef123456',
    }, config, DAOYUAN_WIKI_LEGAL_VERSION);
    const request = new Request('http://127.0.0.1:3000/api/v1/characters/applause/quota', {
      headers: { Cookie: `${config.primaryCookieName}=${created.token}` },
    });

    await expect(readAuthPrincipal(request, ENV)).resolves.toEqual({
      provider: 'discord',
      subject: '123456789012345678',
    });
  });

  it('keeps Wiki embed authentication when primary is absent or corrupt', async () => {
    const config = readAuthSessionRuntimeConfig(ENV);
    const embed = await createDiscordSessionToken({
      id: '987654321098765432',
      username: 'embed_user',
      displayName: '嵌入道友',
      avatarHash: null,
    }, config, DAOYUAN_WIKI_LEGAL_VERSION);
    const url = 'http://127.0.0.1:3000/api/v1/characters/applause/quota';
    const expectedPrincipal = {
      provider: 'discord',
      subject: '987654321098765432',
    };

    await expect(readAuthPrincipal(new Request(url, {
      headers: { Cookie: `${config.embedCookieName}=${embed.token}` },
    }), ENV)).resolves.toEqual(expectedPrincipal);
    await expect(readAuthPrincipal(new Request(url, {
      headers: {
        Cookie: `${config.primaryCookieName}=corrupt; ${config.embedCookieName}=${embed.token}`,
      },
    }), ENV)).resolves.toEqual(expectedPrincipal);
  });

  it('returns null without a valid Auth session', async () => {
    await expect(readAuthPrincipal(
      new Request('http://127.0.0.1:3000/api/v1/characters/applause/quota'),
      ENV,
    )).resolves.toBeNull();
  });

  it('preserves the Wiki configuration error contract', async () => {
    await expect(readAuthPrincipal(
      new Request('http://127.0.0.1:3000/api/v1/characters/applause/quota'),
      { DAOYUAN_ENVIRONMENT: 'development' },
    )).rejects.toEqual(expect.objectContaining({
      name: AuthConfigError.name,
      invalidVariables: ['DAOYUAN_AUTH_SESSION_SECRET'],
    }));
  });
});
