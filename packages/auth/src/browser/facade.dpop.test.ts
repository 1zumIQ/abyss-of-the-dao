import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  DPOP_GRANT_TTL_SECONDS,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  dpopTokenExchangeErrorCodec,
  encodeBoundDpopAttempt,
} from '@daoyuan/auth/contracts';
import type { AuthAdapterFailure } from './types';
import {
  AUTH_ATTEMPT_TIMEOUT_MS,
  DPOP_START_URL,
  EXTERNAL_BRIDGE,
  REQUEST_ID,
  createHarness,
  dpopGrant,
    persistentDpopState,
  startFacade,
  stopStartedFacades,
  success,
  advance,
  fixtureNow,
  settle,
  startAuthTestClock,
  stopAuthTestClock,
} from './__fixtures__/browser-auth-fake';

describe('browser Auth facade DPoP consumer authorization', () => {
  beforeEach(async () => {
    await startAuthTestClock('2026-07-23T08:00:00.000Z');
  });

  const PROOF_FAILURE = {
    kind: 'terminal', stage: 'credential-establishment', reason: 'invalid-credential',
    diagnostics: { error: new Error('signing failed') },
  } as const satisfies AuthAdapterFailure;
  const exchangeError = (error: 'reauth-required' | 'invalid-dpop-proof') => (
    async () => ({ kind: 'error' as const, error })
  );

  afterEach(async () => {
    stopStartedFacades();
    await stopAuthTestClock();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    ['wiki-iframe', WIKI_APPLAUSE_CONSUMER_POLICY_ID, true],
    ['workshop-tavern-iframe', WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, true],
    ['wiki-iframe', WIKI_APPLAUSE_CONSUMER_POLICY_ID, false],
    ['workshop-tavern-iframe', WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, false],
  ] as const)('connects settings on %s using %s (external host: %s)', async (surface, consumerPolicyId, external) => {
    const harness = createHarness();
    if (external) harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.signOut();
    harness.blockEmbedCookies();
    harness.grantConsumers([consumerPolicyId]);
    const { facade, results } = startFacade(harness, surface);

    facade.startLogin('settings', { consumerPolicyId, returnTo: '/workshop/configurations' });
    await settle();
    if (!external) {
      expect(facade.getSnapshot().flow.continuation).toBe('authorize');
      expect(harness.navigationsOf('auth-attempt')).toEqual([]);
      facade.continueLogin();
      // Native navigation must happen in this click, not after another await.
      expect(harness.navigations).toEqual([{ kind: 'auth-attempt', href: DPOP_START_URL }]);
    }
    expect(facade.getSnapshot().flow.noticeKey).toBe('completeAuthorization');
    await advance(500);
    await settle();

    expect(harness.requests('dpop-create').map(([attempt]) => attempt)).toEqual([
      encodeBoundDpopAttempt({
        attemptId: REQUEST_ID,
        consumerPolicyId,
        jkt: 'j'.repeat(43),
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      }),
    ]);
    if (external) expect(harness.navigations).toEqual([
      { kind: 'external-browser', bridge: EXTERNAL_BRIDGE, href: DPOP_START_URL },
    ]);
    expect(results[0]).toMatchObject({
      kind: 'authorized',
      intent: 'settings',
    });
    expect(facade.getSnapshot()).toMatchObject({
      status: 'unauthenticated',
      consumerAuthorizations: [{ consumerPolicyId }],
    });
    facade.stop();
    const restored = startFacade(harness, surface).facade;
    await expect(restored.requireConsumer(consumerPolicyId)).resolves.toMatchObject({
      kind: 'authorized',
    });
    await expect(restored.logout()).resolves.toEqual({ kind: 'success' });
    expect(harness.getDpopState().credential).toBeNull();
    expect(restored.getSnapshot().consumerAuthorizations).toEqual([]);
  });

  it.each(['cancel', 'deadline'] as const)('does not navigate a prepared browser authorization after %s', async (ending) => {
    const harness = createHarness();
    harness.signOut();
    harness.blockEmbedCookies();
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('settings', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await settle();
    expect(facade.getSnapshot().flow.continuation).toBe('authorize');
    if (ending === 'cancel') facade.cancelLogin();
    else await advance(AUTH_ATTEMPT_TIMEOUT_MS);
    facade.continueLogin();
    await settle();
    expect(harness.navigationsOf('auth-attempt')).toEqual([]);
    expect(harness.getDpopState().credential).toBeNull();
    expect(facade.getSnapshot().flow.phase).toBe(ending === 'cancel' ? 'cancelled' : 'failed');
    if (ending === 'deadline') expect(results[0]).toMatchObject({
      kind: 'failure', failure: { reason: 'deadline-exceeded' },
    });
  });

  it('restores only the persistent bundle and converges before operations without a broadcast', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState(
      '00000000-0000-4000-8000-000000000010',
      [
        WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      ],
    ));
    harness.signOut();
    const { facade } = startFacade(harness, 'wiki-iframe');
    await settle();

    expect(facade.getSnapshot().consumerAuthorizations).toHaveLength(2);
    expect(harness.requests('token-exchange')).toEqual([]);
    expect(harness.requests('dpop-proof')).toEqual([]);
    await expect(facade.requireConsumer(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    )).resolves.toMatchObject({ kind: 'authorized' });
    expect(harness.requests('token-exchange')).toEqual([]);

    await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );
    expect(harness.requests('token-exchange')).toHaveLength(1);

    harness.setDpopState(persistentDpopState(
      '00000000-0000-4000-8000-000000000011',
      [
        WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      ],
    ));
    await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );
    expect(harness.requests('token-exchange')).toHaveLength(2);

    harness.setDpopState(persistentDpopState(
      '00000000-0000-4000-8000-000000000012',
      [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID],
    ));
    harness.emitVisible();
    await settle();
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([
      expect.objectContaining({
        consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
        authorizationId: '00000000-0000-4000-8000-000000000012',
      }),
    ]);
  });

  it('preserves an old allowlist until one explicit re-login atomically replaces it', async () => {
    const harness = createHarness();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.setDpopState(persistentDpopState());
    harness.signOut();
    harness.blockEmbedCookies();
    harness.grantConsumers([WIKI_APPLAUSE_CONSUMER_POLICY_ID, WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID]);
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    await settle();

    await expect(facade.requireConsumer(
      WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    )).resolves.toMatchObject({
      kind: 'failure',
      failure: { reason: 'consumer-not-authorized' },
    });
    expect(harness.getDpopState().credential).not.toBeNull();
    expect(harness.requests('dpop-create')).toEqual([]);

    facade.startLogin('prompt', { consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID });
    await settle();
    await advance(500);
    await settle();

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      kind: 'authorized',
    });
    expect(harness.requests('dpop-create')).toHaveLength(1);
    expect(harness.requests('dpop-write')).toHaveLength(1);
    await expect(facade.requireConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
    )).resolves.toMatchObject({ kind: 'authorized' });
  });

  it('lets only one concurrent login win the captured generation CAS', async () => {
    const harness = createHarness();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.signOut();
    harness.blockEmbedCookies();
    const first = startFacade(harness, 'wiki-iframe');
    const second = startFacade(harness, 'wiki-iframe');

    first.facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    second.facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await settle();
    await advance(500);
    await settle();

    const results = [...first.results, ...second.results];
    expect(results).toHaveLength(2);
    expect(results.filter((result) => result.kind === 'authorized')).toHaveLength(1);
    expect(results).toContainEqual(expect.objectContaining({
      kind: 'failure',
      failure: expect.objectContaining({
        stage: 'credential-storage',
        reason: 'session-superseded',
      }),
    }));
    expect(harness.requests('dpop-write')).toHaveLength(2);
    expect(harness.broadcasts).toBe(1);
  });

  it('keeps polling a DPoP attempt through a retryable poll failure', async () => {
    const harness = createHarness();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.signOut();
    harness.blockEmbedCookies();
    harness.respondOnce('dpop-poll', async () => ({
      kind: 'failure',
      failure: { kind: 'retryable', stage: 'result-poll', reason: 'network' },
    }));
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await settle();
    await advance(500 + 1_000);
    await settle();

    expect(harness.requests('dpop-poll')).toHaveLength(2);
    expect(results).toMatchObject([{ kind: 'authorized' }]);
  });

  it('drops a late OAuth grant after logout advances the generation', async () => {
    const harness = createHarness();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.signOut();
    harness.blockEmbedCookies();
    const poll = harness.hold('dpop-poll');
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await settle();
    await advance(500);
    await settle();
    const [attempt] = poll.args!;

    await facade.logout();
    poll.resolve(success({
      status: 'succeeded',
      attempt,
      grant: dpopGrant(attempt.data.jkt),
    }));
    await settle();

    expect(results).toEqual([]);
    expect(harness.requests('dpop-write')).toEqual([]);
    expect(harness.getDpopState().credential).toBeNull();
  });

  it('adds a fresh proof only to the fixed consumer request and drops it on logout', async () => {
    const harness = createHarness();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.signOut();
    harness.blockEmbedCookies();
    const { facade } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await settle();
    await advance(500);
    await settle();

    await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota?characterId=52',
    );
    // One proof binds the token exchange, a second binds the consumer request.
    expect(harness.requests('dpop-proof').map(([, input]) => input)).toEqual([
      { method: 'POST', url: 'https://wiki.example/api/auth/dpop/token' },
      {
        accessToken: 'access.header.signature',
        method: 'GET',
        url: 'https://wiki.example/api/v1/characters/applause/quota?characterId=52',
      },
    ]);
    const [request] = harness.requests('resource');
    expect(request?.[0]).toBe('https://wiki.example/api/v1/characters/applause/quota?characterId=52');
    expect(request?.[1]).toMatchObject({ credentials: 'omit' });
    const headers = new Headers(request?.[1]?.headers);
    expect(headers.get('Authorization')).toBe('DPoP access.header.signature');
    expect(headers.get('DPoP')).toBe('signed-dpop-proof');

    await facade.logout();
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
  });

  it('clears a persistent bundle when an authoritative Cookie session is confirmed', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    const { facade } = startFacade(harness, 'wiki-iframe');
    await settle();

    await expect(facade.loadSession({ force: true })).resolves
      .toMatchObject({ kind: 'authenticated' });

    // The clear is a compare-and-swap on the generation this tab read.
    expect(harness.requests('dpop-clear')).toEqual([['00000000-0000-4000-8000-000000000002']]);
    expect(harness.broadcasts).toBe(1);
    expect(harness.getDpopState().credential).toBeNull();
    expect(facade.getSnapshot()).toMatchObject({
      status: 'authenticated',
      consumerAuthorizations: [],
    });
  });

  it.each([false, true])('preserves a failed exchange response and credential when the diagnostic owner throws: %s', async (reporterThrows) => {
    const harness = createHarness();
    const persistentState = persistentDpopState();
    harness.setDpopState(persistentState);
    harness.signOut();
    const error = new TypeError('Token exchange connection lost');
    harness.respond('token-exchange', async () => ({
      kind: 'failure',
      failure: { kind: 'retryable', stage: 'grant-exchange', reason: 'network', diagnostics: { error } },
    }));
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    const { facade, failures } = startFacade(harness, 'wiki-iframe', { reporterThrows });
    await settle();

    const response = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );

    expect(response.status).toBe(503);
    expect(dpopTokenExchangeErrorCodec.decode(await response.json()).data).toEqual({ error: 'service-unavailable' });
    expect(failures).toEqual([expect.objectContaining({
      stage: 'grant-exchange', diagnostics: { error },
    })]);
    expect(harness.requests('dpop-clear')).toEqual([]);
    expect(harness.getDpopState()).toEqual(persistentState);
    expect(harness.requests('resource')).toEqual([]);
    expect(reportError.mock.calls).toEqual(reporterThrows
      ? [[expect.objectContaining({
          message: 'Browser Auth failure reporter threw',
          cause: expect.objectContaining({ message: 'reporter failed' }),
        })]]
      : []);
  });

  it('reports a throwing diagnostic owner once while every exchange still fails closed', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.signOut();
    harness.respond('token-exchange', async () => ({
      kind: 'failure',
      failure: { kind: 'retryable', stage: 'grant-exchange', reason: 'network', diagnostics: { error: new TypeError('offline') } },
    }));
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    const { facade, failures } = startFacade(harness, 'wiki-iframe', { reporterThrows: true });
    await settle();

    const first = await facade.fetchConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID, '/api/v1/characters/applause/quota');
    const second = await facade.fetchConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID, '/api/v1/characters/applause/quota');

    expect([first.status, second.status]).toEqual([503, 503]);
    expect(failures).toHaveLength(2);
    expect(reportError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      message: 'Browser Auth failure reporter threw',
    }));
  });

  it('invalidates the bundle only for an exact decoded reauth-required response', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.signOut();
    harness.respond('token-exchange', exchangeError('reauth-required'));
    const { facade } = startFacade(harness, 'wiki-iframe');
    await settle();

    const response = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );

    expect(response.status).toBe(401);
    expect(dpopTokenExchangeErrorCodec.decode(await response.json()).data)
      .toEqual({ error: 'reauth-required' });
    expect(harness.requests('dpop-clear')).toContainEqual(['00000000-0000-4000-8000-000000000002']);
    expect(harness.getDpopState().credential).toBeNull();
    expect(harness.broadcasts).toBe(1);
  });

  it('keeps an expired bundle until exchange decodes reauth-required', async () => {
    const harness = createHarness();
    const expiredIssuedAt = Math.floor(fixtureNow() / 1_000)
      - DPOP_GRANT_TTL_SECONDS
      - 60;
    harness.setDpopState(persistentDpopState(
      '00000000-0000-4000-8000-000000000040',
      [WIKI_APPLAUSE_CONSUMER_POLICY_ID],
      expiredIssuedAt,
    ));
    harness.signOut();
    const { facade } = startFacade(harness, 'wiki-iframe');
    await settle();

    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
    await expect(facade.requireConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
    )).resolves.toMatchObject({
      kind: 'failure',
      failure: { reason: 'reauth-required' },
    });
    expect(harness.requests('token-exchange')).toEqual([]);
    expect(harness.requests('dpop-clear')).toEqual([]);
    expect(harness.getDpopState().credential).not.toBeNull();

    harness.respond('token-exchange', exchangeError('reauth-required'));
    const response = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );

    expect(response.status).toBe(401);
    expect(harness.requests('dpop-clear')).toContainEqual(['00000000-0000-4000-8000-000000000040']);
    expect(harness.getDpopState().credential).toBeNull();
  });

  it('does not resume a rejected generation when the anonymous commit fails', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.signOut();
    harness.respond('token-exchange', exchangeError('reauth-required'));
    harness.failStorage('dpop-clear');
    const { facade } = startFacade(harness, 'wiki-iframe');
    await settle();

    const failedCommit = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );
    expect(failedCommit.status).toBe(503);
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);

    const nextOperation = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );
    expect(nextOperation.status).toBe(401);
    expect(harness.requests('token-exchange')).toHaveLength(1);
    expect(harness.getDpopState().credential).not.toBeNull();
  });

  it('reports storage failure without claiming DPoP login or logout success', async () => {
    const loginHarness = createHarness();
    loginHarness.setExternalBridge(EXTERNAL_BRIDGE);
    loginHarness.signOut();
    loginHarness.blockEmbedCookies();
    loginHarness.failStorage('dpop-write');
    const login = startFacade(loginHarness, 'wiki-iframe');
    login.facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await settle();
    await advance(500);
    await settle();

    expect(login.results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        stage: 'credential-storage',
        reason: 'storage-unavailable',
      },
    });
    expect(login.facade.getSnapshot().consumerAuthorizations).toEqual([]);
    expect(loginHarness.broadcasts).toBe(0);

    const logoutHarness = createHarness();
    logoutHarness.setDpopState(persistentDpopState(
      '00000000-0000-4000-8000-000000000030',
    ));
    logoutHarness.signOut();
    logoutHarness.failStorage('dpop-clear');
    const logout = startFacade(logoutHarness, 'wiki-iframe');
    await settle();

    await expect(logout.facade.logout()).resolves.toMatchObject({
      kind: 'failure',
      failure: {
        stage: 'credential-storage',
        reason: 'storage-unavailable',
      },
    });
    expect(logoutHarness.requests('logout')).toEqual([]);
    expect(logoutHarness.broadcasts).toBe(0);
    expect(logout.facade.getSnapshot().consumerAuthorizations).toEqual([]);
  });

  it('keeps a store the browser refuses quiet until a login needs it', async () => {
    const harness = createHarness();
    harness.signOut();
    const cause = new Error('storage refused');
    harness.respond('dpop-read', async () => ({ kind: 'failure', reason: 'storage-unavailable', cause }));
    const { facade, failures } = startFacade(harness, 'wiki-iframe');
    await settle();
    expect(failures).toEqual([]);

    await expect(facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID)).resolves.toMatchObject({
      kind: 'failure', failure: { stage: 'credential-storage', reason: 'storage-unavailable' },
    });
    expect(failures).toEqual([expect.objectContaining({ reason: 'storage-unavailable', diagnostics: { error: cause } })]);
  });

  it('reports a bug in the credential store as itself, not as unavailable storage', async () => {
    const harness = createHarness();
    harness.signOut();
    const bug = new TypeError('decode is not a function');
    harness.respondOnce('dpop-read', async () => { throw bug; });
    const { facade, failures } = startFacade(harness, 'wiki-iframe');
    await settle();

    expect(failures).toEqual([expect.objectContaining({
      stage: 'credential-storage', reason: 'unexpected-http-status', status: 0, diagnostics: { error: bug },
    })]);
    // The next read works, so the page is not left without its state.
    await expect(facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID)).resolves.not.toMatchObject({ kind: 'failure' });
    expect(failures).toHaveLength(1);
  });

  it('preserves the bundle for mismatched errors and local proof failures', async () => {
    const mismatched = createHarness();
    mismatched.setDpopState(persistentDpopState());
    mismatched.signOut();
    // The adapter reports an error under another status than its own as a failure.
    mismatched.respond('token-exchange', async () => ({
      kind: 'failure',
      failure: { kind: 'terminal', stage: 'grant-exchange', reason: 'unexpected-http-status', status: 403 },
    }));
    const first = startFacade(mismatched, 'wiki-iframe');
    await settle();

    const response = await first.facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );
    expect(response.status).toBe(503);
    expect(mismatched.requests('dpop-clear')).toEqual([]);
    expect(mismatched.getDpopState().credential).not.toBeNull();

    const signingFailure = createHarness();
    signingFailure.setDpopState(persistentDpopState(
      '00000000-0000-4000-8000-000000000020',
    ));
    signingFailure.signOut();
    signingFailure.respond('dpop-proof', async () => ({ kind: 'failure', failure: PROOF_FAILURE }));
    const second = startFacade(signingFailure, 'wiki-iframe');
    await settle();

    const unavailable = await second.facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );
    expect(unavailable.status).toBe(503);
    expect(second.failures).toEqual([PROOF_FAILURE]);
    expect(signingFailure.requests('token-exchange')).toEqual([]);
    expect(signingFailure.requests('dpop-clear')).toEqual([]);
    expect(signingFailure.getDpopState().credential).not.toBeNull();

    const resourceSigningFailure = createHarness();
    resourceSigningFailure.setDpopState(persistentDpopState(
      '00000000-0000-4000-8000-000000000021',
    ));
    resourceSigningFailure.signOut();
    resourceSigningFailure.respondOnce('dpop-proof', async () => success('exchange-proof'));
    resourceSigningFailure.respondOnce('dpop-proof', async () => ({ kind: 'failure', failure: PROOF_FAILURE }));
    const third = startFacade(resourceSigningFailure, 'wiki-iframe');
    await settle();

    const resourceUnavailable = await third.facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );
    expect(resourceUnavailable.status).toBe(503);
    expect(resourceSigningFailure.requests('token-exchange')).toHaveLength(1);
    expect(resourceSigningFailure.requests('resource')).toEqual([]);
    expect(resourceSigningFailure.requests('dpop-clear')).toEqual([]);
    expect(resourceSigningFailure.getDpopState().credential).not.toBeNull();
  });

  it('retries invalid exchange proof once and then stops without clearing the bundle', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.signOut();
    harness.respond('token-exchange', exchangeError('invalid-dpop-proof'));
    const { facade } = startFacade(harness, 'wiki-iframe');
    await settle();

    const response = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );

    expect(response.status).toBe(400);
    expect(harness.requests('token-exchange')).toHaveLength(2);
    expect(harness.requests('dpop-proof')).toHaveLength(2);
    expect(harness.requests('dpop-clear')).toEqual([]);
    expect(harness.getDpopState().credential).not.toBeNull();
  });

  it('keeps a recovered proof retry out of diagnostics', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.signOut();
    harness.respondOnce('token-exchange', exchangeError('invalid-dpop-proof'));
    const { facade, failures } = startFacade(harness, 'wiki-iframe');
    await settle();

    const response = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );

    expect(response.status).toBe(204);
    expect(harness.requests('token-exchange')).toHaveLength(2);
    expect(failures).toEqual([]);
  });

  it('ends an in-flight token exchange without starting a late consumer request', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.signOut();
    const pending = harness.hold('token-exchange');
    const { facade } = startFacade(harness, 'wiki-iframe');
    const reading = facade.fetchConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID, '/api/v1/characters/applause/quota');
    const outcome = expect(reading).rejects.toMatchObject({ name: 'AbortError' });
    await settle();
    facade.stop();
    expect(pending.signal?.aborted).toBe(true);
    pending.resolve({ kind: 'success', value: { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      tokenType: 'DPoP', accessToken: 'late-token', expiresAt: new Date(fixtureNow() + 60_000).toISOString() } });
    await outcome;
    expect(harness.requests('resource')).toEqual([]);
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
  });

  it.each([204, 401])('releases the first 401 body and bounds recovery when the retry returns %s', async (status) => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.signOut();
    let cancelledBodies = 0;
    const unreadBody = new ReadableStream({
      cancel() {
        cancelledBodies += 1;
        return new Promise<void>(() => undefined);
      },
    });
    const retryBody = status === 204 ? null : 'Still unauthorized';
    harness.respondOnce('resource', async () => new Response(unreadBody, { status: 401 }));
    harness.respondOnce('resource', async () => new Response(retryBody, { status }));
    const { facade } = startFacade(harness, 'wiki-iframe');
    await settle();

    const response = await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );

    expect(response.status).toBe(status);
    await expect(response.text()).resolves.toBe(retryBody ?? '');
    expect(cancelledBodies).toBe(1);
    expect(harness.requests('token-exchange')).toHaveLength(2);
    expect(harness.requests('resource')).toHaveLength(2);
    expect(harness.requests('dpop-proof')).toHaveLength(4);
    expect(harness.requests('dpop-clear')).toEqual([]);
    expect(harness.getDpopState().credential).not.toBeNull();
  });

  it('rejects a create response whose server binding differs from the current key', async () => {
    const harness = createHarness();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.signOut();
    harness.blockEmbedCookies();
    harness.respondOnce('dpop-create', async (attempt) => success({
      attempt: encodeBoundDpopAttempt({
        ...attempt.data,
        jkt: 'x'.repeat(43),
      }),
      pollSecret: 'p'.repeat(43),
      expiresAt: new Date(fixtureNow() + 5 * 60 * 1_000).toISOString(),
      startUrl: `https://wiki.example/api/auth/discord/start?mode=dpop&attemptId=${attempt.data.attemptId}`,
    }));
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await settle();

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        stage: 'attempt-create',
        reason: 'invalid-credential',
      },
    });
    expect(harness.navigationsOf('external-browser')).toEqual([]);
    expect(harness.requests('dpop-poll')).toEqual([]);
  });

  describe('client clock skew', () => {
    function startSkewedLogin(slowMs: number, consumerPolicyId?: typeof WIKI_APPLAUSE_CONSUMER_POLICY_ID) {
      const harness = createHarness();
      harness.setExternalBridge(EXTERNAL_BRIDGE);
      harness.signOut();
      if (consumerPolicyId) harness.blockEmbedCookies();
      else harness.sessionAfter('external-poll');
      harness.setClockOffset(-slowMs);
      const started = startFacade(harness, 'wiki-iframe');
      started.facade.startLogin('prompt', { returnTo: '/embed/applause', consumerPolicyId });
      return { harness, ...started };
    }

    async function settleLogin() {
      await settle();
      await advance(500);
      await settle();
    }

    it.each([0, 61_000, 5 * 60 * 1_000])('accepts a fresh external attempt on a clock %i ms slow', async (slowMs) => {
      const { harness, results } = startSkewedLogin(slowMs);
      await settleLogin();
      expect(harness.navigationsOf('external-browser')).toHaveLength(1);
      expect(results[0]).toMatchObject({ kind: 'authenticated' });
    });

    it('rejects an external attempt deadline beyond the skew bound', async () => {
      const { harness, results } = startSkewedLogin(7 * 60 * 1_000);
      await settleLogin();
      expect(harness.navigationsOf('external-browser')).toEqual([]);
      expect(results[0]).toMatchObject({
        kind: 'failure', failure: { stage: 'attempt-create', reason: 'unauthorized' },
      });
    });

    it('keeps the local attempt window within the protocol maximum on a slow clock', async () => {
      const harness = createHarness();
      harness.respond('external-poll', async () => success({ status: 'pending' }));
      harness.setExternalBridge(EXTERNAL_BRIDGE);
      harness.signOut();
      harness.setClockOffset(-4 * 60 * 1_000);
      const { facade, results } = startFacade(harness, 'wiki-iframe');
      facade.startLogin('prompt', { returnTo: '/embed/applause' });
      await settleLogin();
      expect(harness.navigationsOf('external-browser')).toHaveLength(1);
      await advance(6 * 60 * 1_000);
      expect(results).toMatchObject([{
        kind: 'failure', failure: { stage: 'result-poll', reason: 'deadline-exceeded' },
      }]);
    });

    it.each([0, 2_000, 4 * 60 * 1_000])('establishes and uses a DPoP grant on a clock %i ms slow', async (slowMs) => {
      const { harness, facade, results } = startSkewedLogin(slowMs, WIKI_APPLAUSE_CONSUMER_POLICY_ID);
      await settleLogin();
      expect(results).toMatchObject([{ kind: 'authorized' }]);
      expect(harness.requests('dpop-write')).toHaveLength(1);
      const response = await facade.fetchConsumer(
        WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        '/api/v1/characters/applause/quota?characterId=52',
      );
      expect(response.status).toBe(204);
      expect(harness.requests('resource')).toHaveLength(1);
    });

    it('rejects a DPoP grant issued beyond the skew bound', async () => {
      const harness = createHarness();
      harness.setExternalBridge(EXTERNAL_BRIDGE);
      harness.signOut();
      harness.blockEmbedCookies();
      harness.respondOnce('dpop-poll', async (attempt) => success({
        status: 'succeeded',
        attempt,
        grant: dpopGrant(undefined, undefined, Math.floor(fixtureNow() / 1_000) + 6 * 60),
      }));
      const { facade, results } = startFacade(harness, 'wiki-iframe');
      facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
      await settleLogin();
      expect(results[0]).toMatchObject({
        kind: 'failure', failure: { stage: 'credential-establishment', reason: 'invalid-credential' },
      });
      expect(harness.requests('dpop-write')).toEqual([]);
    });

    it('rejects an access token expiring beyond the skew bound', async () => {
      const { harness, facade } = startSkewedLogin(0, WIKI_APPLAUSE_CONSUMER_POLICY_ID);
      await settleLogin();
      harness.respondOnce('token-exchange', async (request) => success({
        consumerPolicyId: request.consumerPolicyId,
        tokenType: 'DPoP',
        accessToken: 'access.header.signature',
        expiresAt: new Date(fixtureNow() + 11 * 60 * 1_000).toISOString(),
      }));
      const response = await facade.fetchConsumer(
        WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        '/api/v1/characters/applause/quota?characterId=52',
      );
      expect(response.status).toBe(503);
      expect(harness.requests('resource')).toEqual([]);
    });

    it('does not cache an access token past its lifetime on a slow clock', async () => {
      const { harness, facade } = startSkewedLogin(2 * 60 * 1_000, WIKI_APPLAUSE_CONSUMER_POLICY_ID);
      await settleLogin();
      const path = '/api/v1/characters/applause/quota?characterId=52';
      await facade.fetchConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID, path);
      await facade.fetchConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID, path);
      expect(harness.requests('token-exchange')).toHaveLength(1);
      await advance(5 * 60 * 1_000 + 1_000);
      await facade.fetchConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID, path);
      expect(harness.requests('token-exchange')).toHaveLength(2);
    });
  });

  it('ignores a late DPoP create result from a replaced generation', async () => {
    const harness = createHarness();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.signOut();
    harness.blockEmbedCookies();
    const old = harness.hold('dpop-create');
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await settle();
    expect(old.requested).toBe(true);

    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await settle();
    old.resolve(success({
      attempt: encodeBoundDpopAttempt({
        attemptId: 'o'.repeat(32),
        consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID,
        jkt: 'j'.repeat(43),
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      }),
      pollSecret: 'p'.repeat(43),
      expiresAt: new Date(fixtureNow() + 5 * 60 * 1_000).toISOString(),
      startUrl: `https://wiki.example/api/auth/discord/start?mode=dpop&attemptId=${'o'.repeat(32)}`,
    }));
    await advance(500);
    await settle();

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ kind: 'authorized' });
    expect(harness.requests('dpop-poll')).toHaveLength(1);
  });

  it('prefers a newly valid Cookie session and removes the DPoP authorization', async () => {
    const harness = createHarness();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.signOut();
    harness.blockEmbedCookies();
    const { facade } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await settle();
    await advance(500);
    await settle();

    harness.signIn();
    await facade.loadSession({ force: true });
    await facade.fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      '/api/v1/characters/applause/quota',
    );

    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
    expect(harness.requests('dpop-proof')).toEqual([]);
    expect(harness.requests('resource').at(-1)).toMatchObject([
      'https://wiki.example/api/v1/characters/applause/quota',
      { credentials: 'include' },
    ]);
  });
});
