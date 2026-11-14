import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeJwt } from 'jose';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  encodeBoundDpopAttempt,
  encodeDiscordAuthStartRequest,
} from '@daoyuan/auth/contracts';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import { decryptDiscordSessionToken } from '@daoyuan/auth/session/server';
import { createOAuthState, decryptOAuthState, oauthStateCookieName } from './oauth-state';
import { startDiscordOAuth, startDiscordOAuthAttempt } from './start';
import { completeDiscordOAuthCallback } from './callback';

const rendering = vi.hoisted(() => ({ failNextSuccess: false }));
vi.mock('./callback-response', async (importOriginal) => {
  const original = await importOriginal<typeof import('./callback-response')>();
  return {
    ...original,
    createOAuthCallbackPages(headers: Parameters<typeof original.createOAuthCallbackPages>[0]) {
      const pages = original.createOAuthCallbackPages(headers);
      return {
        ...pages,
        createOAuthCallbackResponse(...args: Parameters<typeof pages.createOAuthCallbackResponse>) {
          if (rendering.failNextSuccess && args[2].ok) {
            rendering.failNextSuccess = false;
            throw new Error('render failed');
          }
          return pages.createOAuthCallbackResponse(...args);
        },
      };
    },
  };
});

const config: DiscordOAuthRuntimeConfig = {
  environment: 'production',
  sessionSecret: Buffer.alloc(32, 3),
  primaryCookieName: '__Host-daoyuan-session',
  embedCookieName: '__Host-daoyuan-embed-session',
  oauthCookiePrefix: '__Host-daoyuan-oauth-',
  secureCookies: true,
  authOrigin: 'https://daoyuan.mayuworld.com',
  clientId: '123456789012345678',
  clientSecret: 'discord-secret',
  callbackUrl: 'https://daoyuan.mayuworld.com/api/auth/discord/callback',
};
const attemptId = 'a'.repeat(32);
const attempt = encodeBoundDpopAttempt({
  attemptId,
  consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  jkt: 'j'.repeat(43),
  legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
});
const external = { create: vi.fn(), claim: vi.fn(), complete: vi.fn(), read: vi.fn(), consume: vi.fn() };
const dpop = { create: vi.fn(), claim: vi.fn(), complete: vi.fn(), read: vi.fn(), consume: vi.fn() };
const embed = { storeOneTimeGrant: vi.fn(), consumeOneTimeGrant: vi.fn() };
const reportFailure = vi.fn();
const dependencies = {
  createDpopAttemptRepository: () => dpop,
  createExternalEmbedAttemptRepository: () => external,
  createEmbedGrantRepository: () => embed,
  resolveDpopSubject: () => 'f'.repeat(64),
  reportFailure,
  noStoreHeaders: { 'Cache-Control': 'private, no-store' },
};

async function callback(
  mode: 'external' | 'dpop' | 'popup',
  query: Record<string, string>,
) {
  const common = { legalVersion: DAOYUAN_WIKI_LEGAL_VERSION, verifier: 'v'.repeat(48) };
  const oauth = await createOAuthState(mode === 'dpop'
    ? { ...common, surface: 'embed', mode, returnTo: '/embed/applause', attempt }
    : mode === 'external'
      ? { ...common, surface: 'embed', mode, returnTo: '/embed/v52/characters/example', attemptId }
      : { ...common, surface: 'embed', mode, returnTo: '/', requestId: 'p'.repeat(32) }, config);
  const url = new URL(config.callbackUrl);
  for (const [key, value] of Object.entries({ state: oauth.value.state, ...query })) url.searchParams.set(key, value);
  return completeDiscordOAuthCallback(new Request(url, {
    headers: { Cookie: `${oauthStateCookieName(config, oauth.value.state)}=${oauth.token}` },
  }), config, dependencies);
}

function popupState(now?: Date) {
  return createOAuthState({
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    verifier: 'v'.repeat(48),
    surface: 'embed',
    mode: 'popup',
    returnTo: '/',
    requestId: 'p'.repeat(32),
  }, config, now);
}

function successfulDiscord() {
  return vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ access_token: 'private-discord-token', token_type: 'Bearer', scope: 'identify' }))
    .mockResolvedValueOnce(Response.json({ id: '123456789012345678', username: 'dao_user', global_name: '道友', avatar: null }));
}

beforeEach(() => {
  vi.resetAllMocks();
  rendering.failNextSuccess = false;
  external.claim.mockResolvedValue(DAOYUAN_WIKI_LEGAL_VERSION);
  dpop.claim.mockResolvedValue(attempt);
  external.complete.mockResolvedValue(true);
  dpop.complete.mockResolvedValue(true);
  embed.storeOneTimeGrant.mockResolvedValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('OAuth admission', () => {
  it('binds ordinary state to the admitted consent request', async () => {
    const input = { surface: 'settings' as const, mode: 'popup' as const, returnTo: '/', legalVersion: DAOYUAN_WIKI_LEGAL_VERSION };
    const started = await startDiscordOAuth(new Request(config.authOrigin, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(encodeDiscordAuthStartRequest(input)),
    }), config, vi.fn());
    expect(started).not.toBeNull();
    await expect(decryptOAuthState(started!.stateCookie.value, config)).resolves.toMatchObject(input);
  });

  it.each(['external', 'dpop'] as const)('binds %s state to the claimed attempt and refuses a consumed attempt', async (mode) => {
    const params = new URLSearchParams({ mode, attemptId, ...(mode === 'external' ? { surface: 'embed', returnTo: '/embed/v52/characters/example' } : {}) });
    const started = await startDiscordOAuthAttempt(params, config, dependencies, vi.fn());
    expect(started).not.toBeNull();
    await expect(decryptOAuthState(started!.stateCookie.value, config)).resolves.toMatchObject({
      mode, legalVersion: DAOYUAN_WIKI_LEGAL_VERSION, ...(mode === 'dpop' ? { attempt } : { attemptId }),
    });
    (mode === 'dpop' ? dpop : external).claim.mockResolvedValueOnce(null);
    await expect(startDiscordOAuthAttempt(params, config, dependencies, vi.fn())).resolves.toBeNull();
  });
});

describe('OAuth completion', () => {
  it.each(['external', 'dpop'] as const)('settles %s cancellation without issuing a browser session', async mode => {
    const result = await callback(mode, { error: 'access_denied' });
    expect((mode === 'external' ? external : dpop).complete).toHaveBeenCalledWith(
      mode === 'external' ? attemptId : attempt, { ok: false, error: 'cancelled' },
    );
    expect(result.sessionToken).toBeUndefined();
    expect(result.stateCookieName).toMatch(/^__Host-daoyuan-oauth-/u);
    expect(result.response.status).toBe(400);
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it.each(['external', 'dpop'] as const)('downgrades cancellation when the %s attempt is unavailable', async mode => {
    (mode === 'external' ? external : dpop).complete.mockResolvedValueOnce(false);
    const result = await callback(mode, { error: 'access_denied' });
    expect(result.sessionToken).toBeUndefined();
    expect(reportFailure).toHaveBeenCalledWith(expect.objectContaining({ stage: `${mode}-relay`, reason: 'attempt-unavailable' }), undefined);
    expect(await result.response.text()).toContain('未能完成');
  });

  it('preserves browser sign-in when an external relay fails', async () => {
    successfulDiscord();
    external.complete.mockRejectedValueOnce(new Error('relay unavailable'));
    const result = await callback('external', { code: 'private-code' });
    expect(result.response.status).toBe(400);
    await expect(decryptDiscordSessionToken(result.sessionToken!, config)).resolves.toMatchObject({ username: 'dao_user' });
    expect(reportFailure).toHaveBeenCalledWith(expect.objectContaining({ stage: 'external-relay' }), expect.any(Error));
    expect(await result.response.text()).not.toContain(result.sessionToken!);
  });

  it('keeps a completed external relay when the success page fails to render', async () => {
    successfulDiscord();
    rendering.failNextSuccess = true;
    const result = await callback('external', { code: 'private-code' });
    expect(external.complete).toHaveBeenCalledTimes(1);
    expect(external.complete).toHaveBeenCalledWith(attemptId, expect.objectContaining({ ok: true }));
    expect(reportFailure).toHaveBeenCalledTimes(1);
    expect(reportFailure).toHaveBeenCalledWith(expect.objectContaining({ stage: 'callback-response' }), expect.any(Error));
    expect(result.response.status).toBe(400);
    expect(result.sessionToken).toBeUndefined();
  });

  it('issues a bound grant without a browser session', async () => {
    successfulDiscord();
    const result = await callback('dpop', { code: 'private-code' });
    const completion = dpop.complete.mock.calls[0]![1];
    expect(decodeJwt(completion.grant)).toMatchObject({ sub: 'f'.repeat(64), cnf: { jkt: attempt.data.jkt } });
    expect(result.sessionToken).toBeUndefined();
    expect(result.response.status).toBe(200);
    expect(await result.response.text()).not.toContain(completion.grant);
  });

  it.each(['external', 'dpop'] as const)('settles %s failure when Discord exchange fails', async mode => {
    const failure = new Error('Discord unavailable');
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(failure);
    const result = await callback(mode, { code: 'private-code' });
    expect(result.sessionToken).toBeUndefined();
    expect((mode === 'external' ? external : dpop).complete).toHaveBeenCalledWith(mode === 'external' ? attemptId : attempt, { ok: false, error: 'failed' });
    expect(reportFailure).toHaveBeenCalledWith(expect.objectContaining({ stage: 'discord-exchange' }), expect.any(Error));
    expect(JSON.stringify(reportFailure.mock.calls)).not.toContain('private-code');
  });

  it('withholds session delivery when the embed grant cannot be stored', async () => {
    successfulDiscord();
    embed.storeOneTimeGrant.mockRejectedValueOnce(new Error('grant unavailable'));
    const result = await callback('popup', { code: 'private-code' });
    expect(result.sessionToken).toBeUndefined();
    expect(result.response.status).toBe(400);
    expect(reportFailure).toHaveBeenCalledWith(expect.objectContaining({ stage: 'embed-grant', requestId: 'p'.repeat(32) }), expect.any(Error));
  });

  it.each([
    ['a fresh state without its Cookie', async () => {
      const fresh = await popupState();
      return { state: fresh.value.state, token: undefined };
    }],
    ['an expired state', async () => {
      const expired = await popupState(new Date(Date.now() - 11 * 60 * 1_000));
      return { state: expired.value.state, token: expired.token };
    }],
    ['a state Cookie bound to another state', async () => {
      const requested = await popupState();
      const other = await popupState();
      return { state: requested.value.state, token: other.token };
    }],
  ])('describes %s as unverified without asserting expiry', async (_case, prepare) => {
    const discord = vi.spyOn(globalThis, 'fetch');
    const { state, token } = await prepare();
    const url = new URL(config.callbackUrl);
    url.searchParams.set('state', state);
    url.searchParams.set('code', 'private-code');
    const result = await completeDiscordOAuthCallback(new Request(url, token === undefined ? {} : {
      headers: { Cookie: `${oauthStateCookieName(config, state)}=${token}` },
    }), config, dependencies);

    const page = await result.response.text();
    expect(result.response.status).toBe(400);
    expect(page).toContain('This sign-in could not be verified.');
    expect(page).toContain('无法验证本次登录。');
    expect(page).not.toContain('Sign-in has expired');
    for (const secret of [state, 'private-code', ...(token === undefined ? [] : [token])]) {
      expect(page).not.toContain(secret);
    }
    expect(result.sessionToken).toBeUndefined();
    expect(discord).not.toHaveBeenCalled();
    expect(embed.storeOneTimeGrant).not.toHaveBeenCalled();
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it('recovers a callback without valid state without touching relays or cookies', async () => {
    const result = await completeDiscordOAuthCallback(new Request(config.callbackUrl), config, dependencies);
    expect(result.stateCookieName).toBeUndefined();
    expect(result.sessionToken).toBeUndefined();
    expect(external.complete).not.toHaveBeenCalled();
    expect(dpop.complete).not.toHaveBeenCalled();
    expect(result.response.headers.get('cache-control')).toBe('private, no-store');
  });
});
