import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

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

function startRequest(query: Record<string, string>): NextRequest {
  const url = new URL('/api/auth/discord/start', ORIGIN);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return new NextRequest(url);
}

describe('/api/auth/discord/start external mode', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', Buffer.alloc(32, 3).toString('base64'));
    vi.stubEnv('DAOYUAN_AUTH_ORIGIN', ORIGIN);
    vi.stubEnv('DAOYUAN_DISCORD_CLIENT_ID', '123456789012345678');
    vi.stubEnv('DAOYUAN_DISCORD_CLIENT_SECRET', 'discord-secret');
    repository.claim.mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('claims the short-lived attempt before redirecting into Discord PKCE', async () => {
    const response = await GET(startRequest({
      surface: 'embed',
      mode: 'external',
      returnTo: '/embed/applause',
      attemptId: ATTEMPT_ID,
    }));

    expect(response.status).toBe(302);
    expect(new URL(response.headers.get('location')!).origin).toBe('https://discord.com');
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(response.headers.get('set-cookie')).toContain('__Host-daoyuan-oauth-');
    expect(repository.claim).toHaveBeenCalledWith(ATTEMPT_ID);
  });

  it('fails closed when an attempt was already claimed or expired', async () => {
    repository.claim.mockResolvedValueOnce(false);

    const response = await GET(startRequest({
      surface: 'embed',
      mode: 'external',
      returnTo: '/embed/applause',
      attemptId: ATTEMPT_ID,
    }));

    expect(response.status).toBe(400);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('keeps the existing embed popup path independent from external Redis', async () => {
    const response = await GET(startRequest({
      surface: 'embed',
      mode: 'popup',
      returnTo: '/embed/applause',
      requestId: 'r'.repeat(32),
    }));

    expect(response.status).toBe(302);
    expect(repository.claim).not.toHaveBeenCalled();
  });
});
