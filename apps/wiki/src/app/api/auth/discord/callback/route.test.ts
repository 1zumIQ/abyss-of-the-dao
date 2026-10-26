import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { decodeJwt, decodeProtectedHeader } from 'jose';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  DPOP_GRANT_AUDIENCE,
  DPOP_GRANT_SCHEMA_VERSION,
  DPOP_GRANT_TYPE,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  encodeBoundDpopAttempt,
} from '@daoyuan/auth/contracts';
import {
  createOAuthState,
  decryptDiscordSessionToken,
  oauthStateCookieName,
  readDiscordOAuthRuntimeConfig,
} from '@/platform/auth/server';

const repository = vi.hoisted(() => ({
  create: vi.fn(),
  claim: vi.fn(),
  complete: vi.fn(),
  read: vi.fn(),
  consume: vi.fn(),
}));
const embedRepository = vi.hoisted(() => ({ storeOneTimeGrant: vi.fn(), consumeOneTimeGrant: vi.fn() }));

vi.mock('@daoyuan/auth/wiki/embed-session', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/auth/wiki/embed-session')>(),
}));

const dpopRepository = vi.hoisted(() => ({
  create: vi.fn(),
  claim: vi.fn(),
  complete: vi.fn(),
  read: vi.fn(),
  consume: vi.fn(),
}));

vi.mock('@daoyuan/auth/wiki/external-embed', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/auth/wiki/external-embed')>(),
}));
vi.mock('@daoyuan/auth/wiki/dpop-consumer', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/auth/wiki/dpop-consumer')>(),
}));
vi.mock('@/platform/auth/repositories', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/auth/repositories')>(),
  createRuntimeEmbedGrantRepository: () => embedRepository,
  createRuntimeExternalEmbedAttemptRepository: () => repository,
  createRuntimeDpopAttemptRepository: () => dpopRepository,
}));

import { GET } from './route';

const ORIGIN = 'https://daoyuan.mayuworld.com';
const ATTEMPT_ID = 'a'.repeat(32);
const DPOP_ATTEMPT = encodeBoundDpopAttempt({
  attemptId: ATTEMPT_ID,
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
});
const DPOP_ATTEMPTS = [
  DPOP_ATTEMPT,
  encodeBoundDpopAttempt({
    ...DPOP_ATTEMPT.data,
    consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  }),
];

async function externalCallbackRequest(query: Record<string, string>): Promise<NextRequest> {
  const config = readDiscordOAuthRuntimeConfig();
  const oauth = await createOAuthState({
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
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

async function homepagePopupCallbackRequest(query: Record<string, string>, surface: 'settings' | 'embed' = 'settings'): Promise<NextRequest> {
  const config = readDiscordOAuthRuntimeConfig();
  const oauth = await createOAuthState({
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    verifier: 'v'.repeat(48),
    surface,
    mode: 'popup',
    returnTo: '/',
    requestId: 'p'.repeat(32),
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

async function dpopCallbackRequest(
  query: Record<string, string>,
  attempt = DPOP_ATTEMPT,
): Promise<NextRequest> {
  const config = readDiscordOAuthRuntimeConfig();
  const oauth = await createOAuthState({
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    verifier: 'v'.repeat(48),
    surface: 'embed',
    mode: 'dpop',
    returnTo: '/embed/applause',
    attempt,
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

describe('/api/auth/discord/callback', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', Buffer.alloc(32, 3).toString('base64'));
    vi.stubEnv('DAOYUAN_AUTH_ORIGIN', ORIGIN);
    vi.stubEnv('DAOYUAN_DISCORD_CLIENT_ID', '123456789012345678');
    vi.stubEnv('DAOYUAN_DISCORD_CLIENT_SECRET', 'discord-secret');
    vi.stubEnv('APPLAUSE_IP_HMAC_SECRET', Buffer.alloc(32, 9).toString('base64'));
    repository.complete.mockResolvedValue(true);
    dpopRepository.complete.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('keeps an ordinary homepage popup login working for a historical Discord grant', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({
        access_token: 'discord-token-1234',
        token_type: 'Bearer',
        scope: 'email identify guilds',
      }))
      .mockResolvedValueOnce(Response.json({
        id: '123456789012345678',
        username: 'dao_user',
        global_name: '道友',
        avatar: null,
        email: 'ignored@example.test',
        verified: true,
      }));

    const response = await GET(await homepagePopupCallbackRequest({ code: 'discord_code' }));
    const html = await response.text();
    const setCookie = response.headers.get('set-cookie') ?? '';

    expect(response.status).toBe(200);
    expect(html).toContain('window.opener.postMessage');
    expect(html).toContain('"ok":true');
    expect(setCookie).toContain('__Host-daoyuan-session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Max-Age=0');
    const sessionToken = /__Host-daoyuan-session=([^;]+)/u.exec(setCookie)?.[1] ?? '';
    const session = await decryptDiscordSessionToken(
      sessionToken,
      readDiscordOAuthRuntimeConfig(),
    );
    expect(session).toMatchObject({
      username: 'dao_user',
      displayName: '道友',
      avatarHash: null,
    });
    expect(session).not.toHaveProperty('email');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.map(([input]) => String(input)).join('\n')).not.toContain('/guilds');
    expect(repository.complete).not.toHaveBeenCalled();
    expect(dpopRepository.complete).not.toHaveBeenCalled();
  });

  it('records cancellation and returns HTML without attempt credentials', async () => {
    const response = await GET(await externalCallbackRequest({ error: 'access_denied' }));
    const html = await response.text();

    expect(repository.complete).toHaveBeenCalledWith(
      ATTEMPT_ID,
      { ok: false, error: 'cancelled' },
    );
    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toContain('text/html');
    expect(html).not.toContain(ATTEMPT_ID);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('stores the encrypted session in the relay and still signs into the system browser', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({
        access_token: 'discord-token-1234',
        token_type: 'Bearer',
        scope: 'identify',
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
    await expect(decryptDiscordSessionToken(
      completion?.sessionToken ?? '',
      readDiscordOAuthRuntimeConfig(),
    )).resolves.toMatchObject({
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    expect(response.status).toBe(200);
    expect(html).not.toContain(completion?.sessionToken);
    expect(response.headers.get('set-cookie')).toContain('__Host-daoyuan-session=');
    expect(response.headers.get('set-cookie')).toContain('HttpOnly');
  });

  it('records a failed relay result when Discord exchange fails', async () => {
    const logs = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Discord unavailable'));

    const response = await GET(await externalCallbackRequest({ code: 'discord_code' }));

    expect(repository.complete).toHaveBeenCalledWith(
      ATTEMPT_ID,
      { ok: false, error: 'failed' },
    );
    expect(response.status).toBe(400);
    expect(logs).toHaveBeenCalledWith(expect.stringContaining('"stage":"discord-exchange"'));
  });

  it('identifies the rejecting Discord request, status and response body', async () => {
    const logs = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(
      { message: 'You are being rate limited.' },
      { status: 429 },
    ));

    const response = await GET(await externalCallbackRequest({ code: 'discord_code' }));

    expect(response.status).toBe(400);
    const record = JSON.parse(String(logs.mock.calls[0]![0])) as Record<string, unknown>;
    expect(record).toMatchObject({
      event: 'oauth_callback_failure', stage: 'discord-exchange', errorType: 'DiscordProviderError',
      providerRequest: 'token', providerReason: 'status', providerStatus: 429,
      exception: {
        name: 'DiscordProviderError',
        message: 'Discord response failed',
        properties: {
          request: 'token', reason: 'status', providerStatus: 429,
          providerBody: JSON.stringify({ message: 'You are being rate limited.' }),
        },
      },
    });
    expect(JSON.stringify(logs.mock.calls)).not.toContain('discord_code');
  });

  it('completes DPoP cancellation without creating a browser session', async () => {
    const response = await GET(await dpopCallbackRequest({ error: 'access_denied' }));

    expect(dpopRepository.complete).toHaveBeenCalledWith(
      DPOP_ATTEMPT,
      { ok: false, error: 'cancelled' },
    );
    expect(response.status).toBe(400);
    expect(response.headers.get('set-cookie')).not.toContain('__Host-daoyuan-session=');
    expect(repository.complete).not.toHaveBeenCalled();
  });

  it.each(DPOP_ATTEMPTS)('returns a generic DPoP failure for $data.consumerPolicyId', async (attempt) => {
    const logs = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('Discord unavailable'));

    const response = await GET(await dpopCallbackRequest({ code: 'discord_code' }, attempt));

    expect(dpopRepository.complete).toHaveBeenCalledWith(attempt, { ok: false, error: 'failed' });
    expect(response.status).toBe(400);
    expect(logs).toHaveBeenCalledWith(expect.stringContaining('"stage":"discord-exchange"'));
    expect(response.headers.get('set-cookie')).not.toContain('__Host-daoyuan-session=');
  });

  it.each(DPOP_ATTEMPTS)('stores only a bound grant for $data.consumerPolicyId without a session Cookie', async (attempt) => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(Response.json({
        access_token: 'discord-token-1234',
        token_type: 'Bearer',
        scope: 'identify',
      }))
      .mockResolvedValueOnce(Response.json({
        id: '123456789012345678',
        username: 'dao_user',
        global_name: '道友',
        avatar: null,
      }));

    const response = await GET(await dpopCallbackRequest({ code: 'discord_code' }, attempt));
    const completion = dpopRepository.complete.mock.calls[0]?.[1];

    expect(completion).toMatchObject({
      ok: true,
      grant: expect.stringMatching(/^[^.]+\.[^.]+\.[^.]+$/u),
    });
    const grant = completion?.grant as string;
    expect(decodeProtectedHeader(grant)).toEqual({
      alg: 'HS256',
      typ: DPOP_GRANT_TYPE,
    });
    const claims = decodeJwt(grant);
    expect(claims).toMatchObject({
      schemaVersion: DPOP_GRANT_SCHEMA_VERSION,
      iss: 'daoyuan:production',
      aud: DPOP_GRANT_AUDIENCE,
      sub: expect.stringMatching(/^[a-f0-9]{64}$/u),
      consumerPolicyIds: [
        WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      ],
      cnf: { jkt: DPOP_ATTEMPT.data.jkt },
    });
    expect(claims.exp).toBe((claims.iat as number) + 30 * 24 * 60 * 60);
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain(grant);
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).not.toContain('__Host-daoyuan-session=');
    expect(setCookie).toContain('Max-Age=0');
  });
  it.each(['discord-exchange', 'embed-grant', 'external-relay', 'dpop-relay'] as const)(
    'logs the actual %s failure while preserving historical failed results', async (stage) => {
      const logs = vi.spyOn(console, 'error').mockImplementation(() => {});
      const failure = new Error('Relay storage unavailable at https://redis.example/v2/relay');
      const fetchMock = vi.spyOn(globalThis, 'fetch');
      if (stage === 'discord-exchange') fetchMock.mockRejectedValueOnce(failure);
      else fetchMock
        .mockResolvedValueOnce(Response.json({ access_token: 'discord-token-1234', token_type: 'Bearer', scope: 'identify' }))
        .mockResolvedValueOnce(Response.json({ id: '123456789012345678', username: 'dao_user', global_name: '道友', avatar: null }));
      if (stage === 'embed-grant') embedRepository.storeOneTimeGrant.mockRejectedValueOnce(failure);
      if (stage === 'external-relay') repository.complete.mockRejectedValueOnce(failure);
      if (stage === 'dpop-relay') dpopRepository.complete.mockRejectedValueOnce(failure);
      const request = stage === 'external-relay'
        ? await externalCallbackRequest({ code: 'private_code' })
        : stage === 'dpop-relay'
          ? await dpopCallbackRequest({ code: 'private_code' })
          : await homepagePopupCallbackRequest({ code: 'private_code' }, 'embed');
      const response = await GET(request);
      const html = await response.text();
      expect(response.status).toBe(400);
      expect(html).not.toContain('Relay storage unavailable');
      expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
      expect(response.headers.get('set-cookie')?.includes('__Host-daoyuan-session=')).toBe(stage === 'external-relay');
      expect(logs).toHaveBeenCalledWith(expect.stringContaining(`"stage":"${stage}"`));
      const serialized = JSON.stringify(logs.mock.calls);
      expect(serialized).toContain('Relay storage unavailable at https://redis.example/v2/relay');
      // Credentials stay out of the log: the authorization code, Discord token and attempt.
      expect(serialized).not.toContain('private_code');
      expect(serialized).not.toContain('discord-token');
      expect(serialized).not.toContain(ATTEMPT_ID);
      if (stage === 'embed-grant' || stage === 'discord-exchange') {
        expect(html).toContain('"error":"failed"');
        expect(logs).toHaveBeenCalledWith(expect.stringContaining(`"requestId":"${'p'.repeat(32)}"`));
      }
    },
  );

  it.each(['external', 'dpop'] as const)(
    'reports an unavailable %s attempt when recording a cancellation', async (mode) => {
      const logs = vi.spyOn(console, 'error').mockImplementation(() => {});
      const target = mode === 'external' ? repository : dpopRepository;
      target.complete.mockResolvedValueOnce(false);
      const response = await GET(await (mode === 'external'
        ? externalCallbackRequest({ error: 'access_denied' })
        : dpopCallbackRequest({ error: 'access_denied' })));
      expect(response.status).toBe(400);
      const page = new DOMParser().parseFromString(await response.text(), 'text/html');
      expect(page.body.textContent).not.toContain('已取消');
      expect(page.body.textContent).toContain('未能完成');
      expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
      expect(response.headers.get('set-cookie')).not.toContain('__Host-daoyuan-session=');
      expect(logs).toHaveBeenCalledWith(expect.stringContaining(`"stage":"${mode}-relay","reason":"attempt-unavailable"`));
    },
  );

});
