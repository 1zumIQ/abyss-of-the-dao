import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  externalAuthAttemptCreateResponseCodec,
  encodeExternalAuthAttemptCreateRequest,
} from '@daoyuan/auth/contracts';
import { EXTERNAL_EMBED_AUTH_ATTEMPT_TTL_SECONDS } from '@daoyuan/auth/wiki/external-embed';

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

import { POST } from './route';

const ROUTE_URL = 'https://daoyuan.mayuworld.com/api/auth/embed/external/attempt';

function createRequest(returnTo = '/embed/applause'): Request {
  return new Request(ROUTE_URL, {
    method: 'POST',
    headers: {
      Origin: 'https://daoyuan.mayuworld.com',
      'Sec-Fetch-Site': 'same-origin',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(encodeExternalAuthAttemptCreateRequest({
      returnTo,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    })),
  });
}

describe('/api/auth/embed/external/attempt', () => {
  beforeEach(() => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'production');
    vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', Buffer.alloc(32, 3).toString('base64'));
    vi.stubEnv('DAOYUAN_AUTH_ORIGIN', 'https://daoyuan.mayuworld.com');
    vi.stubEnv('DAOYUAN_DISCORD_CLIENT_ID', '123456789012345678');
    vi.stubEnv('DAOYUAN_DISCORD_CLIENT_SECRET', 'discord-secret');
    repository.create.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('creates a no-store attempt whose URL contains no polling secret', async () => {
    const response = await POST(createRequest('/embed/v52/characters/example'));
    const body = externalAuthAttemptCreateResponseCodec.decode(await response.json()).data;

    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(body?.attemptId).toMatch(/^[A-Za-z0-9_-]{32}$/u);
    expect(body?.pollSecret).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    const startUrl = new URL(body!.startUrl);
    expect(startUrl.pathname).toBe('/api/auth/discord/start');
    expect(startUrl.searchParams.get('returnTo')).toBe('/embed/v52/characters/example');
    expect(startUrl.searchParams.get('attemptId')).toBe(body?.attemptId);
    expect(body?.startUrl).not.toContain(body!.pollSecret);
    expect(repository.create).toHaveBeenCalledWith(
      body?.attemptId,
      expect.stringMatching(/^[a-f0-9]{64}$/u),
      DAOYUAN_WIKI_LEGAL_VERSION,
      EXTERNAL_EMBED_AUTH_ATTEMPT_TTL_SECONDS,
    );
  });

  it('rejects non-embed return paths and missing browser attestation', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const invalidBody = new Request(ROUTE_URL, {
      method: 'POST',
      headers: {
        Origin: 'https://daoyuan.mayuworld.com',
        'Sec-Fetch-Site': 'same-origin',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        schemaVersion: 1,
        data: { returnTo: '/v52' },
      }),
    });
    expect((await POST(invalidBody)).status).toBe(400);

    const unattested = new Request(ROUTE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(encodeExternalAuthAttemptCreateRequest({
        returnTo: '/embed/applause',
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      })),
    });
    expect((await POST(unattested)).status).toBe(403);
    expect(errors).not.toHaveBeenCalled();
  });

  it('reports an unavailable attempt store with the original error', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const cause = new Error('attempt store offline');
    repository.create.mockRejectedValueOnce(cause);
    expect((await POST(createRequest())).status).toBe(503);
    expect(JSON.parse(String(errors.mock.calls[0]![0]))).toMatchObject({
      event: 'auth_request_failure', operation: 'create_external_embed_attempt', stage: 'create_attempt',
      exception: { message: cause.message },
    });
  });
});
