import { readVerifiedAuthSession } from '@daoyuan/auth/server/principal';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { DAOYUAN_WIKI_LEGAL_VERSION } from '@daoyuan/auth/contracts';
import { describe, expect, it } from 'vitest';

const ENV = {
  DAOYUAN_ENVIRONMENT: 'development',
  DAOYUAN_AUTH_SESSION_SECRET: Buffer.alloc(32, 3).toString('base64'),
};
const NOW = new Date();

describe('shared Auth principal verifier', () => {
  it('returns the minimal verified principal and identity snapshot', async () => {
    const config = readAuthSessionRuntimeConfig(ENV);
    const created = await createDiscordSessionToken({
      id: '123456789012345678',
      username: 'dao_user',
      displayName: '道友',
      avatarHash: 'a_abcdef123456',
    }, config, DAOYUAN_WIKI_LEGAL_VERSION, NOW);
    const request = new Request('http://127.0.0.1/workshop', {
      headers: { Cookie: `${config.primaryCookieName}=${created.token}` },
    });

    await expect(readVerifiedAuthSession(request, ENV, { now: NOW })).resolves.toEqual({
      principal: { provider: 'discord', subject: '123456789012345678' },
      identitySnapshot: {
        username: 'dao_user',
        displayName: '道友',
        avatarHash: 'a_abcdef123456',
      },
      issuedAt: Math.floor(NOW.getTime() / 1_000),
    });
  });

  it('is primary-only by default', async () => {
    const config = readAuthSessionRuntimeConfig(ENV);
    const created = await createDiscordSessionToken({
      id: '123456789012345678',
      username: 'dao_user',
      displayName: '道友',
      avatarHash: null,
    }, config, DAOYUAN_WIKI_LEGAL_VERSION, NOW);
    const request = new Request('http://127.0.0.1/workshop', {
      headers: { Cookie: `${config.embedCookieName}=${created.token}` },
    });
    await expect(readVerifiedAuthSession(request, ENV)).resolves.toBeNull();
  });
});
