import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  decodeExternalAuthAttemptResultResponse,
  encodeExternalAuthAttemptResultRequest,
} from '@daoyuan/auth/contracts';
import { readAuthSessionRuntimeConfig } from '@/platform/auth/server';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';

import { digestExternalAuthPollSecret } from '@daoyuan/auth/wiki/external-embed';

const repository = vi.hoisted(() => ({
  create: vi.fn(),
  claim: vi.fn(),
  complete: vi.fn(),
  read: vi.fn(),
  consume: vi.fn(),
}));

vi.mock('@daoyuan/auth/wiki/external-embed', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/auth/wiki/external-embed')>(),
}));
vi.mock('@/platform/auth/repositories', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/auth/repositories')>(),
  createRuntimeExternalEmbedAttemptRepository: () => repository,
}));

import { GET as getSession } from '@/app/api/auth/session/route';
import { POST } from './route';

const URL = 'https://daoyuan.mayuworld.com/api/auth/embed/external/attempt/result';
const ATTEMPT_ID = 'a'.repeat(32);
const POLL_SECRET = 's'.repeat(43);

function resultRequest(secret = POLL_SECRET): Request {
  return new Request(URL, {
    method: 'POST',
    headers: {
      Origin: 'https://daoyuan.mayuworld.com',
      'Sec-Fetch-Site': 'same-origin',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(encodeExternalAuthAttemptResultRequest({
      attemptId: ATTEMPT_ID,
      pollSecret: secret,
    })),
  });
}

describe('/api/auth/embed/external/attempt/result', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', Buffer.alloc(32, 3).toString('base64'));
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('atomically consumes success, writes the partitioned cookie, and exposes no token', async () => {
    const config = readAuthSessionRuntimeConfig();
    const created = await createDiscordSessionToken({
      id: '123456789012345678',
      username: 'dao_user',
      displayName: '道友',
      avatarHash: null,
    }, config, DAOYUAN_WIKI_LEGAL_VERSION);
    const completed = {
      status: 'completed' as const,
      secretDigest: digestExternalAuthPollSecret(POLL_SECRET),
      result: { ok: true as const, sessionToken: created.token },
    };
    repository.read.mockResolvedValueOnce(completed);
    repository.consume.mockResolvedValueOnce(completed);

    const response = await POST(resultRequest());
    const body: unknown = await response.json();

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(decodeExternalAuthAttemptResultResponse(body)).toEqual({ status: 'succeeded' });
    expect(JSON.stringify(body)).not.toContain(created.token);
    const setCookie = response.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${config.embedCookieName}=${created.token}`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=none');
    expect(setCookie).toContain('Partitioned');
    expect(repository.consume).toHaveBeenCalledTimes(1);

    const sessionResponse = await getSession(new Request(
      'https://daoyuan.mayuworld.com/api/auth/session',
      { headers: { Cookie: `${config.embedCookieName}=${created.token}` } },
    ));
    expect(await sessionResponse.json()).toMatchObject({
      data: { authenticated: true, profile: { username: 'dao_user' } },
    });
  });

  it('keeps matching in-progress attempts pending without consuming them', async () => {
    repository.read.mockResolvedValueOnce({
      status: 'started',
      secretDigest: digestExternalAuthPollSecret(POLL_SECRET),
    });

    const response = await POST(resultRequest());

    expect(response.status).toBe(200);
    expect(decodeExternalAuthAttemptResultResponse(await response.json()))
      .toEqual({ status: 'pending' });
    expect(repository.consume).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('rejects a wrong secret without consuming a completed result', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    repository.read.mockResolvedValueOnce({
      status: 'completed',
      secretDigest: digestExternalAuthPollSecret(POLL_SECRET),
      result: { ok: false, error: 'failed' },
    });

    const response = await POST(resultRequest('x'.repeat(43)));

    expect(response.status).toBe(401);
    expect(repository.consume).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(errors).not.toHaveBeenCalled();
  });

  it('reports polling infrastructure failure without request credentials', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const cause = new Error('poll store offline');
    repository.read.mockRejectedValueOnce(cause);
    expect((await POST(resultRequest())).status).toBe(503);
    expect(JSON.parse(String(errors.mock.calls[0]![0]))).toMatchObject({
      event: 'auth_request_failure', operation: 'poll_external_embed_attempt', stage: 'poll_attempt',
      exception: { message: cause.message },
    });
    expect(JSON.stringify(errors.mock.calls)).not.toContain(POLL_SECRET);
  });

  it('rejects requests without same-origin browser attestation', async () => {
    const response = await POST(new Request(URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(encodeExternalAuthAttemptResultRequest({
        attemptId: ATTEMPT_ID,
        pollSecret: POLL_SECRET,
      })),
    }));

    expect(response.status).toBe(403);
    expect(repository.read).not.toHaveBeenCalled();
  });
});
