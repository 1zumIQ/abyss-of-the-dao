import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  decodeDiscordAuthStartResponse,
  encodeBoundDpopAttempt,
  encodeDiscordAuthStartRequest,
} from '@daoyuan/auth/contracts';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

import { GET, POST } from './route';

const ORIGIN = 'https://daoyuan.mayuworld.com';
const ATTEMPT_ID = 'a'.repeat(32);
const DPOP_ATTEMPT = encodeBoundDpopAttempt({
  attemptId: ATTEMPT_ID,
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
});

function getRequest(query: Record<string, string>): NextRequest {
  const url = new URL('/api/auth/discord/start', ORIGIN);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return new NextRequest(url);
}

function postRequest(body: unknown, attested = true): NextRequest {
  return new NextRequest(`${ORIGIN}/api/auth/discord/start`, {
    method: 'POST',
    headers: {
      ...(attested ? {
        Origin: ORIGIN,
        'Sec-Fetch-Site': 'same-origin',
      } : {}),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

describe('/api/auth/discord/start', () => {
  beforeEach(() => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('DAOYUAN_AUTH_SESSION_SECRET', Buffer.alloc(32, 3).toString('base64'));
    vi.stubEnv('DAOYUAN_AUTH_ORIGIN', ORIGIN);
    vi.stubEnv('DAOYUAN_DISCORD_CLIENT_ID', '123456789012345678');
    vi.stubEnv('DAOYUAN_DISCORD_CLIENT_SECRET', 'discord-secret');
    repository.claim.mockResolvedValue(DAOYUAN_WIKI_LEGAL_VERSION);
    dpopRepository.claim.mockResolvedValue(DPOP_ATTEMPT);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('creates ordinary OAuth state only from an attested current consent POST', async () => {
    const body = encodeDiscordAuthStartRequest({
      surface: 'embed',
      mode: 'popup',
      returnTo: '/embed/applause',
      requestId: 'r'.repeat(32),
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    const response = await POST(postRequest(body));
    const decoded = decodeDiscordAuthStartResponse(await response.json());

    expect(response.status).toBe(201);
    expect(new URL(decoded!.authorizeUrl).origin).toBe('https://discord.com');
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('set-cookie')).toContain('__Host-daoyuan-oauth-');
    expect(repository.claim).not.toHaveBeenCalled();
  });

  it('rejects direct ordinary GETs and public legal-version assertions', async () => {
    const direct = await GET(getRequest({
      surface: 'settings',
      mode: 'redirect',
      returnTo: '/v52',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    }));
    expect(direct.status).toBe(400);
    expect(direct.headers.get('location')).toBeNull();
    expect(direct.headers.get('set-cookie')).toBeNull();
  });

  it('rejects missing, stale, and unattested consent POSTs', async () => {
    const current = encodeDiscordAuthStartRequest({
      surface: 'settings',
      mode: 'redirect',
      returnTo: '/v52',
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    });
    const missing = await POST(postRequest({
      ...current,
      data: { ...current.data, legalVersion: undefined },
    }));
    const stale = await POST(postRequest({
      ...current,
      data: { ...current.data, legalVersion: '2026-01-01' },
    }));
    const unattested = await POST(postRequest(current, false));

    expect(missing.status).toBe(400);
    expect(stale.status).toBe(400);
    expect(unattested.status).toBe(403);
    expect(missing.headers.get('set-cookie')).toBeNull();
    expect(stale.headers.get('set-cookie')).toBeNull();
  });

  it('claims a version-bound external attempt before redirecting to Discord', async () => {
    const response = await GET(getRequest({
      surface: 'embed',
      mode: 'external',
      returnTo: '/embed/applause',
      attemptId: ATTEMPT_ID,
    }));

    expect(response.status).toBe(302);
    expect(new URL(response.headers.get('location')!).origin).toBe('https://discord.com');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
    expect(repository.claim).toHaveBeenCalledWith(ATTEMPT_ID);
  });

  it('fails closed when an external attempt was already claimed or expired', async () => {
    repository.claim.mockResolvedValueOnce(null);
    const response = await GET(getRequest({
      surface: 'embed',
      mode: 'external',
      returnTo: '/embed/applause',
      attemptId: ATTEMPT_ID,
    }));

    expect(response.status).toBe(400);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('claims and binds a versioned DPoP attempt before redirecting to Discord', async () => {
    const response = await GET(getRequest({ mode: 'dpop', attemptId: ATTEMPT_ID }));

    expect(response.status).toBe(302);
    expect(dpopRepository.claim).toHaveBeenCalledWith(ATTEMPT_ID);
    expect(repository.claim).not.toHaveBeenCalled();
    expect(response.headers.get('set-cookie')).toContain('__Host-daoyuan-oauth-');
  });

  it('fails closed when the DPoP attempt is expired or already claimed', async () => {
    dpopRepository.claim.mockResolvedValueOnce(null);
    const response = await GET(getRequest({ mode: 'dpop', attemptId: ATTEMPT_ID }));

    expect(response.status).toBe(400);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
  });
});
