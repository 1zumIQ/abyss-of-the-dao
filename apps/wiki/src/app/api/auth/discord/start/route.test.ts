import {
  AUTH_FAILURE_ID_HEADER,
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  discordAuthStartResponseCodec,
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

vi.mock('@/platform/auth/repositories', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/platform/auth/repositories')>(),
  createRuntimeExternalEmbedAttemptRepository: () => repository,
  createRuntimeDpopAttemptRepository: () => dpopRepository,
}));

import { GET, POST } from './route';
import { readDiscordOAuthRuntimeConfig } from '@/platform/auth/server';
import { decryptOAuthState } from '@daoyuan/auth/wiki/discord-oauth';
import { runPromise } from '@daoyuan/effect-kit/run';

const ORIGIN = 'https://daoyuan.mayuworld.com';
const ATTEMPT_ID = 'a'.repeat(32);
const CLAIM_DIGEST = /^[a-f0-9]{64}$/u;
const DPOP_ATTEMPT = encodeBoundDpopAttempt({
  attemptId: ATTEMPT_ID,
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
});

function getRequest(query: Record<string, string>, cookie?: string): NextRequest {
  const url = new URL('/api/auth/discord/start', ORIGIN);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return new NextRequest(url, cookie === undefined ? {} : { headers: { Cookie: cookie } });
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

const FORM_REQUEST = encodeDiscordAuthStartRequest({
  surface: 'settings',
  mode: 'redirect',
  returnTo: '/embed/applause',
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
});

function formRequest(body: unknown = FORM_REQUEST, origin = ORIGIN): NextRequest {
  return new NextRequest(`${ORIGIN}/api/auth/discord/start`, {
    method: 'POST',
    headers: {
      Origin: origin,
      'Sec-Fetch-Site': origin === ORIGIN ? 'same-origin' : 'cross-site',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ request: JSON.stringify(body) }).toString(),
  });
}

describe('/api/auth/discord/start', () => {
  beforeEach(() => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'production');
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

  it('sets a top-level OAuth state cookie and responds to a native form with a 303 to Discord', async () => {
    const response = await POST(formRequest());

    expect(response.status).toBe(303);
    const authorizeUrl = new URL(response.headers.get('location')!);
    expect(authorizeUrl.origin).toBe('https://discord.com');
    const setCookie = response.headers.get('set-cookie')!;
    expect(setCookie).toContain('__Host-daoyuan-oauth-');
    expect(setCookie.toLowerCase()).toContain('samesite=lax');
    expect(setCookie.toLowerCase()).not.toContain('partitioned');
    const token = setCookie.split(';', 1)[0]!.split('=', 2)[1]!;
    await expect(runPromise(decryptOAuthState(token, readDiscordOAuthRuntimeConfig()))).resolves.toMatchObject({
      ...FORM_REQUEST.data,
      state: authorizeUrl.searchParams.get('state'),
    });
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it.each([
    ['shipped Workshop popup', { ...FORM_REQUEST, data: {
      ...FORM_REQUEST.data, mode: 'popup', requestId: 'r'.repeat(32), returnTo: '/workshop',
    } }, ORIGIN, 400],
    ['obsolete consent', { ...FORM_REQUEST, data: { ...FORM_REQUEST.data, legalVersion: '2026-01-01' } }, ORIGIN, 400],
    ['foreign origin', FORM_REQUEST, 'https://other.example', 403],
  ])('renders a readable form error for %s without state cookies', async (_reason, body, origin, status) => {
    const response = await POST(formRequest(body, origin));

    expect(response.status).toBe(status);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
    const page = new DOMParser().parseFromString(await response.text(), 'text/html');
    expect(page.querySelector('h1')?.textContent?.trim()).toBeTruthy();
    if (status === 400) {
      const link = page.querySelector('section:not([hidden]) a');
      expect(link?.getAttribute('href')).toBe('/');
      expect(link?.hasAttribute('target')).toBe(false);
    }
  });

  it('renders a readable unavailable form error when OAuth configuration is unavailable', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubEnv('DAOYUAN_DISCORD_CLIENT_SECRET', '');
    const response = await POST(formRequest());

    expect(response.status).toBe(503);
    expect(response.headers.get(AUTH_FAILURE_ID_HEADER)).toBe(JSON.parse(String(errors.mock.calls[0]?.[0])).failureId);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(JSON.parse(String(errors.mock.calls[0]![0]))).toMatchObject({
      event: 'auth_request_failure', operation: 'start_discord_oauth', stage: 'config',
      exception: { message: expect.any(String) },
    });
  });

  it('creates ordinary OAuth state only from an attested current consent POST', async () => {
    const response = await POST(postRequest(FORM_REQUEST));
    const decoded = discordAuthStartResponseCodec.decode(await response.json()).data;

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
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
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
    expect(errors).not.toHaveBeenCalled();
  });

  it('reports an attempt claim failure without logging OAuth request inputs', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const cause = new Error('attempt claim unavailable');
    dpopRepository.claim.mockRejectedValueOnce(cause);
    const response = await GET(getRequest({ mode: 'dpop', attemptId: ATTEMPT_ID }));
    expect(response.status).toBe(503);
    expect(JSON.parse(String(errors.mock.calls[0]![0]))).toMatchObject({
      event: 'auth_request_failure', operation: 'start_discord_attempt', stage: 'claim_attempt',
      exception: { message: cause.message },
    });
    expect(JSON.stringify(errors.mock.calls)).not.toContain(ATTEMPT_ID);
  });

  it('keeps the claim token on an unsettled claim so the retry presents the same claim', async () => {
    using errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const query = { surface: 'embed', mode: 'external', returnTo: '/embed/applause', attemptId: ATTEMPT_ID };
    repository.claim.mockRejectedValueOnce(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
    const failed = await GET(getRequest(query));

    expect(failed.status).toBe(503);
    expect(failed.headers.get(AUTH_FAILURE_ID_HEADER)).toBe(JSON.parse(String(errors.mock.calls[0]?.[0])).failureId);
    const [claimCookie] = failed.headers.getSetCookie();
    expect(claimCookie).toMatch(/^__Host-daoyuan-oauth-claim-[\w-]+=[\w-]{43};/u);
    expect(claimCookie!.toLowerCase()).toEqual(expect.stringContaining('httponly'));
    expect(claimCookie!.toLowerCase()).toEqual(expect.stringContaining('samesite=lax'));
    const presented = claimCookie!.split(';', 1)[0]!;
    expect(JSON.stringify(errors.mock.calls)).not.toContain(presented.split('=', 2)[1]);

    const retried = await GET(getRequest(query, presented));
    expect(retried.status).toBe(302);
    const [firstDigest, secondDigest] = repository.claim.mock.calls.map(([, digest]) => digest);
    expect(secondDigest).toBe(firstDigest);
    expect(retried.headers.getSetCookie()).toContainEqual(
      expect.stringMatching(new RegExp(`^${presented.split('=', 1)[0]}=;.*Max-Age=0`, 'u')),
    );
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
    expect(repository.claim).toHaveBeenCalledWith(ATTEMPT_ID, expect.stringMatching(CLAIM_DIGEST));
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
    expect(dpopRepository.claim).toHaveBeenCalledWith(ATTEMPT_ID, expect.stringMatching(CLAIM_DIGEST));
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
