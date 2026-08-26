import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  encodeBoundDpopAttempt,
} from '@daoyuan/auth/contracts';

const repository = vi.hoisted(() => ({
  create: vi.fn(),
  claim: vi.fn(),
  complete: vi.fn(),
  read: vi.fn(),
  consume: vi.fn(),
}));
const dpopRepository = vi.hoisted(() => ({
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
vi.mock('@/modules/auth/dpop-consumer/server', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/modules/auth/dpop-consumer/server')>(),
  createRuntimeDpopAttemptRepository: () => dpopRepository,
}));

import { GET } from './route';

const ORIGIN = 'https://daoyuan.mayuworld.com';
const ATTEMPT_ID = 'a'.repeat(32);
const DPOP_ATTEMPT = encodeBoundDpopAttempt({
  attemptId: ATTEMPT_ID,
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
});

function startRequest(
  query: Record<string, string>,
  includeLegalVersion = true,
): NextRequest {
  const url = new URL('/api/auth/discord/start', ORIGIN);
  if (includeLegalVersion) {
    url.searchParams.set('legalVersion', DAOYUAN_WIKI_LEGAL_VERSION);
  }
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
    dpopRepository.claim.mockResolvedValue(DPOP_ATTEMPT);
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

  it('claims and binds a DPoP attempt before redirecting into Discord', async () => {
    const response = await GET(startRequest({
      mode: 'dpop',
      attemptId: ATTEMPT_ID,
    }));

    expect(response.status).toBe(302);
    expect(dpopRepository.claim).toHaveBeenCalledWith(ATTEMPT_ID);
    expect(repository.claim).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toContain('__Host-daoyuan-oauth-');
  });

  it('fails closed when the DPoP attempt is expired or already claimed', async () => {
    dpopRepository.claim.mockResolvedValueOnce(null);

    const response = await GET(startRequest({
      mode: 'dpop',
      attemptId: ATTEMPT_ID,
    }));

    expect(response.status).toBe(400);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('fails closed before OAuth when legal consent is missing or stale', async () => {
    const query = {
      surface: 'settings',
      mode: 'redirect',
      returnTo: '/v52',
    };
    const missing = await GET(startRequest(query, false));
    const stale = await GET(startRequest({
      ...query,
      legalVersion: '2026-01-01',
    }));

    expect(missing.status).toBe(400);
    expect(stale.status).toBe(400);
    expect(missing.headers.get('set-cookie')).toBeNull();
    expect(stale.headers.get('set-cookie')).toBeNull();
  });
});
