import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeJwt } from 'jose';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  encodeBoundDpopAttempt,
  encodeDiscordAuthStartRequest,
} from '@daoyuan/auth/contracts';
import type { DiscordOAuthRuntimeConfig } from '@daoyuan/auth/wiki/config';
import { AUTH_REDIRECT_RESULT_TYPE, encodeAuthResultMessage } from '@daoyuan/auth/contracts';
import { createOAuthState, decryptOAuthState, oauthStateCookieName } from './oauth-state';
import { startDiscordOAuth } from './start';
import { completeDiscordOAuthCallback } from './callback';
import { runPromise } from '@daoyuan/effect-kit/run';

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
          if (rendering.failNextSuccess && args[1].ok) {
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
const reportFailure = vi.fn();
const reportWarning = vi.fn();
const dependencies = {
  createDpopAttemptRepository: () => dpop,
  createExternalEmbedAttemptRepository: () => external,
  resolveDpopSubject: () => 'f'.repeat(64),
  reportFailure,
  reportWarning,
  noStoreHeaders: { 'Cache-Control': 'private, no-store' },
};

async function callback(
  mode: 'external' | 'dpop',
  query: Record<string, string>,
) {
  const common = { legalVersion: DAOYUAN_WIKI_LEGAL_VERSION, verifier: 'v'.repeat(48) };
  const oauth = await runPromise(createOAuthState(mode === 'dpop'
    ? { ...common, surface: 'embed', mode, returnTo: '/embed/applause', attempt }
    : { ...common, surface: 'embed', mode, returnTo: '/embed/v52/characters/example', attemptId }, config));
  const url = new URL(config.callbackUrl);
  for (const [key, value] of Object.entries({ state: oauth.value.state, ...query })) url.searchParams.set(key, value);
  return runPromise(completeDiscordOAuthCallback(new Request(url, {
    headers: { Cookie: `${oauthStateCookieName(config, oauth.value.state)}=${oauth.token}` },
  }), config, dependencies));
}

function redirectState(now?: Date) {
  return runPromise(createOAuthState({
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    verifier: 'v'.repeat(48),
    surface: 'settings',
    mode: 'redirect',
    returnTo: '/',
  }, config, now));
}

function successfulDiscord() {
  return vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ access_token: 'private-discord-token', token_type: 'Bearer', scope: 'identify' }))
    .mockResolvedValueOnce(Response.json({ id: '123456789012345678', username: 'dao_user', global_name: '道友', avatar: null }));
}

beforeEach(() => {
  vi.resetAllMocks();
  rendering.failNextSuccess = false;
  external.complete.mockResolvedValue(true);
  dpop.complete.mockResolvedValue(true);
});
afterEach(() => vi.restoreAllMocks());

/**
 * One ordinary sign-in callback, and the same callback URL again as the
 * browser sends it once the response has cleared the state Cookie.
 */
async function ordinaryCallback() {
  const oauth = await runPromise(createOAuthState({
    legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    verifier: 'v'.repeat(48),
    surface: 'settings',
    mode: 'redirect',
    returnTo: '/v52?tab=auth#account',
  }, config));
  const url = new URL(config.callbackUrl);
  url.searchParams.set('state', oauth.value.state);
  url.searchParams.set('code', 'private-code');
  const cookieName = oauthStateCookieName(config, oauth.value.state);
  const result = await runPromise(completeDiscordOAuthCallback(new Request(url, {
    headers: { Cookie: `${cookieName}=${oauth.token}` },
  }), config, dependencies));
  return {
    cookieName,
    result,
    replay: () => runPromise(completeDiscordOAuthCallback(new Request(url), config, dependencies)),
  };
}

describe('OAuth provider rejection', () => {
  // Synthetic provider bodies: real responses, codes and tokens stay out of tests.
  it.each([
    ['invalid_request', 400],
    ['invalid_grant', 400],
  ] as const)('reports a redirect token %s apart and returns a failed result once', async (providerError, status) => {
    // #1086: a redirect callback whose token POST Discord rejected with 400.
    const discord = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(
      { error: providerError, error_description: 'synthetic description' },
      { status },
    ));

    const { cookieName, result, replay } = await ordinaryCallback();

    expect(discord).toHaveBeenCalledOnce();
    expect(reportFailure).toHaveBeenCalledOnce();
    expect(reportFailure).toHaveBeenCalledWith(expect.objectContaining({
      event: 'oauth_callback_failure',
      mode: 'redirect',
      stage: 'discord-exchange',
      providerRequest: 'token',
      providerReason: 'status',
      providerStatus: status,
      providerError,
    }), expect.any(Error));
    expect(JSON.stringify(reportFailure.mock.calls)).not.toContain('private-code');
    // The page stores the failed result for the returning page, clears the
    // state Cookie and issues no session.
    const page = await result.response.text();
    expect(result.response.status).toBe(400);
    expect(page).toContain(JSON.stringify(encodeAuthResultMessage({
      type: AUTH_REDIRECT_RESULT_TYPE, surface: 'settings', ok: false, error: 'failed',
    })));
    expect(page).toContain('window.location.replace("/v52?tab=auth#account")');
    expect(page).not.toContain('private-code');
    expect(result.stateCookieName).toBe(cookieName);
    expect(result.sessionToken).toBeUndefined();

    // Loading the callback again cannot exchange the same code a second time.
    const replayed = await replay();
    expect(discord).toHaveBeenCalledOnce();
    expect(replayed.sessionToken).toBeUndefined();
    expect(await replayed.response.text()).toContain('Couldn’t verify sign-in');
  });
});

describe('OAuth admission', () => {
  it('binds ordinary state to the admitted consent request', async () => {
    const input = { surface: 'settings' as const, mode: 'redirect' as const, returnTo: '/', legalVersion: DAOYUAN_WIKI_LEGAL_VERSION };
    const started = await runPromise(startDiscordOAuth(new Request(config.authOrigin, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(encodeDiscordAuthStartRequest(input)),
    }), config, vi.fn()));
    await expect(runPromise(decryptOAuthState(started!.stateCookie.value, config))).resolves.toMatchObject(input);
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
    expect(reportWarning).toHaveBeenCalledWith(expect.objectContaining({
      stage: `${mode}-relay`, reason: 'attempt-unavailable', attemptState: 'missing',
    }));
    expect(reportFailure).not.toHaveBeenCalled();
    expect(await result.response.text()).toContain('失败，请返回原页面');
  });

  // #1198: an expired or already settled attempt is expected; a refusal the store cannot explain is a failure.
  it.each([
    { stored: null, attemptState: 'missing', report: 'warning' },
    { stored: { status: 'completed' }, attemptState: 'completed', report: 'warning' },
    { stored: { status: 'started' }, attemptState: 'started', report: 'failure' },
    // The read that failed is the report's evidence.
    { stored: new Error('store unavailable'), attemptState: 'unreadable', report: 'failure' },
  ] as const)('classifies an unavailable signed-in attempt that reads as $attemptState', async ({ stored, attemptState, report }) => {
    successfulDiscord();
    external.complete.mockResolvedValueOnce(false);
    if (stored instanceof Error) external.read.mockRejectedValueOnce(stored);
    else external.read.mockResolvedValueOnce(stored);
    const result = await callback('external', { code: 'private-code' });
    expect(result.response.status).toBe(400);
    const facts = expect.objectContaining({ stage: 'external-relay', reason: 'attempt-unavailable', attemptState });
    if (report === 'warning') {
      expect(reportWarning).toHaveBeenCalledExactlyOnceWith(facts);
      expect(reportFailure).not.toHaveBeenCalled();
    } else {
      expect(reportFailure).toHaveBeenCalledExactlyOnceWith(facts, stored instanceof Error ? stored : undefined);
      expect(reportWarning).not.toHaveBeenCalled();
    }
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

  it.each([
    ['a fresh state without its Cookie', async () => {
      const fresh = await redirectState();
      return { state: fresh.value.state, token: undefined };
    }],
    ['an expired state', async () => {
      const expired = await redirectState(new Date(Date.now() - 11 * 60 * 1_000));
      return { state: expired.value.state, token: expired.token };
    }],
    ['a state Cookie bound to another state', async () => {
      const requested = await redirectState();
      const other = await redirectState();
      return { state: requested.value.state, token: other.token };
    }],
  ])('describes %s as unverified without asserting expiry', async (_case, prepare) => {
    const discord = vi.spyOn(globalThis, 'fetch');
    const { state, token } = await prepare();
    const url = new URL(config.callbackUrl);
    url.searchParams.set('state', state);
    url.searchParams.set('code', 'private-code');
    const result = await runPromise(completeDiscordOAuthCallback(new Request(url, token === undefined ? {} : {
      headers: { Cookie: `${oauthStateCookieName(config, state)}=${token}` },
    }), config, dependencies));

    const page = await result.response.text();
    expect(result.response.status).toBe(400);
    expect(page).toContain('Couldn’t verify sign-in');
    expect(page).toContain('无法验证本次登录');
    for (const secret of [state, 'private-code', ...(token === undefined ? [] : [token])]) {
      expect(page).not.toContain(secret);
    }
    expect(result.sessionToken).toBeUndefined();
    expect(discord).not.toHaveBeenCalled();
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it('recovers a callback without valid state without touching relays or cookies', async () => {
    const result = await runPromise(completeDiscordOAuthCallback(new Request(config.callbackUrl), config, dependencies));
    expect(result.stateCookieName).toBeUndefined();
    expect(result.sessionToken).toBeUndefined();
    expect(external.complete).not.toHaveBeenCalled();
    expect(dpop.complete).not.toHaveBeenCalled();
    expect(result.response.headers.get('cache-control')).toBe('private, no-store');
  });
});
