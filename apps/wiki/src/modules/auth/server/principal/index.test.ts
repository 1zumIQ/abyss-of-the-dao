import { createDiscordSessionToken } from '../../session/server';
import { readAuthSessionRuntimeConfig } from '../config';
import { readAuthPrincipal } from './index';

const SESSION_SECRET = Buffer.alloc(32, 3).toString('base64');
const ENV = {
  VERCEL_ENV: 'development',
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
    }, config);
    const request = new Request('http://127.0.0.1:3000/api/v1/characters/applause/quota', {
      headers: { Cookie: `${config.primaryCookieName}=${created.token}` },
    });

    await expect(readAuthPrincipal(request, ENV)).resolves.toEqual({
      provider: 'discord',
      subject: '123456789012345678',
    });
  });

  it('returns null without a valid Auth session', async () => {
    await expect(readAuthPrincipal(
      new Request('http://127.0.0.1:3000/api/v1/characters/applause/quota'),
      ENV,
    )).resolves.toBeNull();
  });
});
