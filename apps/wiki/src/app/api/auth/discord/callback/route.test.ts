import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  createOAuthState,
  oauthStateCookieName,
  readDiscordOAuthRuntimeConfig,
} from '@/modules/auth/server';

const repository = vi.hoisted(() => ({
  create: vi.fn(),
  claim: vi.fn(),
  complete: vi.fn(),
  read: vi.fn(),
  consume: vi.fn(),
}));

vi.mock('@/modules/auth/external-embed/server', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/auth/external-embed/server')>(),
  createRuntimeExternalEmbedAttemptRepository: () => repository,
}));

import { GET } from './route';

const ORIGIN = 'https://daoyuan.mayuworld.com';
const ATTEMPT_ID = 'a'.repeat(32);

async function externalCallbackRequest(query: Record<string, string>): Promise<NextRequest> {
  const config = readDiscordOAuthRuntimeConfig();
  const oauth = await createOAuthState({
    verifier: 'v'.repeat(48),
    surface: 'embed',
    mode: 'external',
    returnTo: '/embed/v52/characters/example',
    attemptId: ATTEMPT_ID,
  }, config);
  const url = new URL('/api/auth/discord/callback', ORIGIN);
  for (const [key, value] of Object.entries({ state: oauth.value.state, ...query })) {
    url.searchParams.set(key, value);
  }
  return new NextRequest(url, {
    headers: {
      Cookie: `${oauthStateCookieName(config, oauth.value.state)}=${oauth.token}`,
    },
  });
}

describe('/api/auth/discord/callback external mode', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', Buffer.alloc(32, 3).toString('base64'));
    vi.stubEnv('DAOYUAN_AUTH_ORIGIN', ORIGIN);
    vi.stubEnv('DAOYUAN_DISCORD_CLIENT_ID', '123456789012345678');
    vi.stubEnv('DAOYUAN_DISCORD_CLIENT_SECRET', 'discord-secret');
    repository.complete.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('records Discord cancellation and renders a transport-free return page', async () => {
    const response = await GET(await externalCallbackRequest({ error: 'access_denied' }));
    const html = await response.text();

    expect(repository.complete).toHaveBeenCalledWith(
      ATTEMPT_ID,
      { ok: false, error: 'cancelled' },
    );
    expect(response.status).toBe(400);
    expect(html).toContain('已取消 Discord 登录，请返回 TauriTavern 重试。');
    expect(html).not.toContain('window.opener');
    expect(html).not.toContain(ATTEMPT_ID);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('stores the encrypted session in the relay and still signs into the system browser', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({
        access_token: 'discord-token-1234',
        token_type: 'Bearer',
        scope: 'identify guilds',
      }))
      .mockResolvedValueOnce(Response.json({
        id: '123456789012345678',
        username: 'dao_user',
        global_name: '道友',
        avatar: null,
      }));

    const response = await GET(await externalCallbackRequest({ code: 'discord_code' }));
    const html = await response.text();
    const completion = repository.complete.mock.calls[0]?.[1];

    expect(completion).toMatchObject({ ok: true });
    expect(completion?.sessionToken).toEqual(expect.any(String));
    expect(completion?.sessionToken.length).toBeGreaterThan(100);
    expect(response.status).toBe(200);
    expect(html).toContain('Discord 已连接，请返回 TauriTavern；当前页面可以关闭。');
    expect(html).not.toContain(completion?.sessionToken);
    expect(response.headers.get('set-cookie')).toContain('__Host-daoyuan-session=');
    expect(response.headers.get('set-cookie')).toContain('HttpOnly');
  });

  it('records a failed relay result when Discord exchange fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Discord unavailable'));

    const response = await GET(await externalCallbackRequest({ code: 'discord_code' }));

    expect(repository.complete).toHaveBeenCalledWith(
      ATTEMPT_ID,
      { ok: false, error: 'failed' },
    );
    expect(response.status).toBe(400);
    expect(await response.text()).toContain('登录接力未能完成');
  });
});
