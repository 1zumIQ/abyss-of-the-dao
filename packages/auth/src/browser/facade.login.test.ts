import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AUTH_BROWSER_SCHEMA_VERSION,
  AUTH_POPUP_MESSAGE_TYPE,
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  encodeAuthResultMessage,
} from '@daoyuan/auth/contracts';
import { createBrowserAuthFacade } from './facade';
import type { BrowserAuthPorts } from './ports';
import type { AuthAdapterFailure } from './types';
import {
  AUTH_ATTEMPT_TIMEOUT_MS,
  EXTERNAL_AUTH_START_URL,
  EXTERNAL_BRIDGE,
  REQUEST_ID,
  createHarness,
    startFacade,
  stopStartedFacades,
  advance,
  settle,
  startAuthTestClock,
  stopAuthTestClock,
} from './__fixtures__/browser-auth-fake';

const POLL_UNAVAILABLE = {
  kind: 'retryable', stage: 'result-poll', reason: 'server-unavailable',
} as const satisfies AuthAdapterFailure;


/** Starts a prompt login and returns from the OAuth popup with an embed grant. */
async function loginThroughEmbedPopup(
  harness: ReturnType<typeof createHarness>,
  facade: ReturnType<typeof startFacade>['facade'],
): Promise<void> {
  facade.startLogin('prompt');
  await settle();
  harness.completePopup({ surface: 'embed', grant: 'embed-grant' });
  await settle();
}
describe('browser Auth facade login', () => {
  beforeEach(async () => {
    await startAuthTestClock('2026-07-23T08:00:00.000Z');
  });

  afterEach(async () => {
    stopStartedFacades();
    await stopAuthTestClock();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('allows initially blocked Safari storage to reach login and submits immediately after its grant', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.blockEmbedCookies();
    const storage = harness.hold('storage-access');
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    await expect(facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID)).resolves.toMatchObject({ kind: 'unauthenticated' });
    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    expect(storage.requested).toBe(true);
    expect(harness.navigations).toEqual([]);
    harness.hang('session');
    storage.resolve({ attempted: true, granted: true });
    await settle();
    expect(harness.navigations).toEqual([{ kind: 'login-form', request: {
      surface: 'embed', mode: 'popup', requestId: REQUEST_ID,
      returnTo: '/v52?tab=auth#account', legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    } }]);
    expect(facade.getSnapshot().flow.phase).toBe('waiting-result');
    expect(results).toEqual([]);
  });

  it('starts top-level OAuth with native POST navigation without an HTTP preflight', () => {
    const harness = createHarness();
    const { facade } = startFacade(harness);
    facade.startLogin('settings');
    expect(harness.navigationsOf('login-form')).toMatchObject([{ request: { mode: 'popup', surface: 'settings' } }]);
  });

  it.each([
    {
      surface: 'wiki-top-level',
      intent: 'settings',
      returnTo: undefined,
      expectedReturnTo: '/v52?tab=auth#account',
      consumerPolicyId: undefined,
    },
    {
      surface: 'workshop-top-level',
      intent: 'prompt',
      returnTo: '/workshop/dashboard?tab=drafts#current',
      expectedReturnTo: '/workshop/dashboard?tab=drafts#current',
      consumerPolicyId: undefined,
    },
    {
      surface: 'workshop-top-level',
      intent: 'prompt',
      returnTo: '/workshop/packages/example',
      expectedReturnTo: '/workshop/packages/example',
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    },
  ] as const)('preserves $surface redirect navigation ($consumerPolicyId)', async ({
    surface, intent, returnTo, expectedReturnTo, consumerPolicyId,
  }) => {
    const harness = createHarness();
    harness.setPrefersRedirect(true);
    harness.signOut();
    const { facade, results } = startFacade(harness, surface);

    facade.startLogin(intent, { consumerPolicyId, returnTo });
    await settle();

    expect(harness.pendingRedirects).toEqual([{
      surface: intent,
      returnTo: expectedReturnTo,
    }]);
    expect(harness.navigations).toEqual([{ kind: 'login-form', request: {
      surface: intent,
      mode: 'redirect',
      returnTo: expectedReturnTo,
      legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    } }]);
    expect(results).toEqual([{ kind: 'redirected', intent }]);
  });

  it('keeps desktop Workshop login in a popup', async () => {
    const harness = createHarness();
    const { facade } = startFacade(harness, 'workshop-top-level');
    facade.startLogin('prompt', { returnTo: '/workshop/dashboard' });
    expect(harness.navigations).toEqual([{ kind: 'login-form', request: {
      surface: 'prompt', mode: 'popup', returnTo: '/workshop/dashboard',
      requestId: REQUEST_ID, legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
    } }]);
  });

  it('reports a native form submission failure without claiming a redirect', async () => {
    const harness = createHarness();
    harness.blockNavigation();
    const { facade, results } = startFacade(harness, 'workshop-top-level');
    facade.startLogin('prompt', { returnTo: '/workshop/dashboard' });
    expect(results[0]).toMatchObject({ kind: 'failure', failure: { reason: 'navigation-unavailable' } });
    expect(harness.pendingRedirects).toEqual([]);
  });

  it('confirms top-level login without any popup handle or result transport', async () => {
    const harness = createHarness();
    harness.signOut();
    const { facade, results } = startFacade(harness);
    facade.startLogin('settings');
    await advance(1000);
    expect(results).toEqual([]);
    harness.signIn();
    facade.continueLogin();
    await settle();
    expect(results[0]).toMatchObject({ kind: 'authenticated' });
    expect(harness.navigationsOf('login-form')).toHaveLength(1);
  });

  it('keeps a Workshop consumer popup waiting when no handle is available', async () => {
    const harness = createHarness();
    harness.signOut();
    const { facade, results } = startFacade(harness, 'workshop-top-level');
    facade.startLogin('prompt', {
      consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
      returnTo: '/workshop/packages/example',
    });
    await advance(10_000);
    expect(harness.navigationsOf('login-form')).toHaveLength(1);
    expect(facade.getSnapshot().flow.phase).toBe('waiting-result');
    expect(results).toEqual([]);
  });

  it('coalesces duplicate embed login clicks within the current attempt', async () => {
    const harness = createHarness();
    harness.signOut();
    const { facade } = startFacade(harness, 'wiki-iframe');
    await facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await settle();
    expect(facade.getSnapshot().flow.continuation).toBe('authorize');
    facade.continueLogin();
    facade.continueLogin();
    await settle();
    expect(harness.navigationsOf('login-form')).toHaveLength(1);
    expect(harness.requests('embed-probe')).toHaveLength(1);
    expect(facade.getSnapshot().flow.phase).toBe('waiting-result');
  });

  it('keeps Cookie login available when this browser has no DPoP storage API', async () => {
    const harness = createHarness();
    harness.setDpopStorageSupported(false);
    harness.signOut();
    const { facade, results } = startFacade(harness, 'wiki-top-level');
    await expect(facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID))
      .resolves.toMatchObject({ kind: 'unauthenticated' });
    facade.startLogin('settings', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    harness.signIn();
    facade.continueLogin();
    await settle();
    expect(results[0]).toMatchObject({ kind: 'authenticated' });
  });

  it('waits for a fresh click after denied Storage Access before starting OAuth', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.answerStorageAccess({ attempted: true, granted: false });
    const { facade } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await settle();
    expect(harness.navigationsOf('login-form')).toEqual([]);
    expect(facade.getSnapshot().flow.continuation).toBe('authorize');
    facade.continueLogin();
    expect(harness.navigationsOf('login-form')).toHaveLength(1);
    expect(harness.requests('storage-access')).toHaveLength(1);
    expect(facade.getSnapshot().flow.continuation).toBe('confirm-session');
  });

  it.each(['deadline', 'cancel'] as const)('aborts the initial consumer session read on %s', async (ending) => {
    const harness = createHarness();
    const read = harness.hold('session', { onAbort: 'reject' });
    const { facade } = startFacade(harness, 'wiki-iframe');

    const result = facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
    await settle();
    if (ending === 'cancel') {
      facade.cancelLogin();
      await expect(result).resolves.toEqual({ kind: 'superseded' });
    } else {
      await advance(10_000);
      await expect(result).resolves.toMatchObject({
        kind: 'failure',
        failure: { stage: 'capability-probe', reason: 'deadline-exceeded' },
      });
    }
    expect(read.signal?.aborted).toBe(true);
    expect(harness.navigationsOf('login-form')).toEqual([]);
  });

  it('drops a denied-storage continuation when the flow is cancelled', async () => {
    const harness = createHarness();
    harness.answerStorageAccess({ attempted: true, granted: false });
    const { facade } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');
    await settle();
    facade.cancelLogin();
    facade.continueLogin();
    expect(harness.navigationsOf('login-form')).toEqual([]);
    expect(facade.getSnapshot().flow.continuation).toBeUndefined();
  });

  it('accepts a popup result only from the exact origin and popup source', async () => {
    const harness = createHarness();
    const { facade, results } = startFacade(harness);
    facade.startLogin('settings');
    const result = encodeAuthResultMessage({
      type: AUTH_POPUP_MESSAGE_TYPE,
      requestId: REQUEST_ID,
      ok: true,
      surface: 'settings',
    });

    harness.emitWindowMessage({
      data: result,
      origin: 'https://attacker.example',
      source: harness.popup,
    });
    harness.emitWindowMessage({
      data: result,
      origin: 'https://wiki.example',
      source: {},
    });
    harness.emitWindowMessage({
      data: {
        schemaVersion: AUTH_BROWSER_SCHEMA_VERSION + 1,
        data: result,
      },
      origin: 'https://wiki.example',
      source: harness.popup,
    });
    for (const invalid of [
      { ...result, data: { ...result.data, requestId: 'other-request-id-1234' } },
      { ...result, data: { ...result.data, requestId: undefined } },
      { ...result, data: { ...result.data, surface: 'embed' } },
      encodeAuthResultMessage({ type: AUTH_POPUP_MESSAGE_TYPE, ok: false, error: 'failed', requestId: REQUEST_ID }),
    ]) {
      harness.emitWindowMessage({ data: invalid, origin: 'https://wiki.example', source: harness.popup });
    }
    await settle();
    expect(harness.requests('session')).toEqual([]);
    expect(results).toEqual([]);

    harness.emitWindowMessage({
      data: result,
      origin: 'https://wiki.example',
      source: harness.popup,
    });
    await settle();

    expect(harness.requests('session')).toHaveLength(1);
    expect(results[0]).toMatchObject({
      kind: 'authenticated',
      intent: 'settings',
    });
  });

  it.each(['settings', 'embed'] as const)('ends a %s popup attempt on its failed result and opens a fresh one next', async (surface) => {
    // #1087: the callback page posts this failure after Discord's token endpoint answered 500.
    const harness = createHarness();
    harness.signOut();
    const { facade, results } = startFacade(harness, surface === 'embed' ? 'wiki-iframe' : 'wiki-top-level');
    const intent = surface === 'embed' ? 'prompt' : 'settings';
    facade.startLogin(intent);
    await settle();
    expect(harness.navigationsOf('login-form')).toHaveLength(1);
    expect(facade.getSnapshot().flow.phase).toBe('waiting-result');
    const sessionReads = harness.requests('session').length;

    harness.emitWindowMessage({
      origin: 'https://wiki.example',
      source: harness.popup,
      data: encodeAuthResultMessage({
        type: AUTH_POPUP_MESSAGE_TYPE, requestId: REQUEST_ID, surface, ok: false, error: 'failed',
      }),
    });
    await settle();

    expect(facade.getSnapshot().flow.phase).toBe('failed');
    expect(results).toEqual([expect.objectContaining({
      kind: 'failure',
      failure: { kind: 'terminal', stage: 'oauth-callback', reason: 'invalid-credential' },
    })]);
    // A failure result establishes nothing: no session read and no embed grant.
    expect(harness.requests('session')).toHaveLength(sessionReads);
    expect(harness.requests('embed-bootstrap')).toEqual([]);

    facade.startLogin(intent);
    await settle();
    expect(harness.navigationsOf('login-form')).toHaveLength(2);
    expect(facade.getSnapshot().flow.phase).toBe('waiting-result');
  });

  it('keeps embed bootstrap fallback behind the accepted OAuth grant', async () => {
    const harness = createHarness();
    const { facade, results, failures } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt');
    await settle();
    expect(harness.requests('storage-access')).toHaveLength(1);
    expect(harness.navigationsOf('login-form')).toHaveLength(1);
    expect(harness.requests('embed-bootstrap')).toEqual([]);

    harness.completePopup({ surface: 'embed', grant: 'embed-grant' });
    await settle();

    expect(harness.requests('embed-bootstrap').map(([grant]) => grant)).toEqual(['embed-grant']);
    expect(results[0]).toMatchObject({
      kind: 'authenticated',
    });
    expect(failures).toEqual([]);
  });

  it('adopts a granted primary Storage Access session after OAuth returns', async () => {
    const harness = createHarness();
    harness.answerStorageAccess({ attempted: true, granted: true });
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    await loginThroughEmbedPopup(harness, facade);
    expect(harness.requests('embed-sync')).toHaveLength(1);
    expect(harness.requests('embed-bootstrap')).toEqual([]);
    expect(results[0]).toMatchObject({ kind: 'authenticated' });
  });

  it('recovers a returned grant that cannot establish embed Cookies through a fresh storage gesture', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.fail('embed-bootstrap', { kind: 'terminal', stage: 'credential-establishment', reason: 'invalid-credential' });
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    await loginThroughEmbedPopup(harness, facade);
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow.continuation).toBe('confirm-session');
    harness.answerStorageAccess({ attempted: true, granted: true });
    harness.signIn();
    facade.continueLogin();
    await settle();
    expect(results[0]).toMatchObject({ kind: 'authenticated' });
    expect(harness.navigationsOf('login-form')).toHaveLength(1);
    expect(harness.requests('embed-bootstrap')).toHaveLength(1);
  });

  it.each([
    { reason: 'network', status: undefined, noticeKey: 'network' },
    { reason: 'server-unavailable', status: 503, noticeKey: 'serviceUnavailable' },
  ] as const)('keeps a $reason bootstrap failure and reports it once before manual recovery', async ({
    reason, status, noticeKey,
  }) => {
    const harness = createHarness();
    const failure = {
      kind: 'retryable',
      stage: 'session-confirmation',
      reason,
      diagnostics: { error: new Error(reason), ...(status === undefined ? {} : { status }), failureId: 'f'.repeat(32) },
    } satisfies AuthAdapterFailure;
    harness.respondOnce('embed-bootstrap', async () => ({ kind: 'failure', failure }));
    const { facade, results, failures } = startFacade(harness, 'wiki-iframe');
    await loginThroughEmbedPopup(harness, facade);

    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow).toMatchObject({ continuation: 'confirm-session', noticeKey });
    expect(failures).toEqual([failure]);

    facade.continueLogin();
    await settle();
    expect(results[0]).toMatchObject({ kind: 'authenticated' });
    expect(harness.requests('embed-bootstrap')).toHaveLength(1);
    expect(failures).toHaveLength(1);
  });

  it('keeps Cookie guidance for a bootstrapped session the browser did not keep', async () => {
    const harness = createHarness();
    harness.signOut();
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    await loginThroughEmbedPopup(harness, facade);
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow).toMatchObject({
      continuation: 'confirm-session', noticeKey: 'browserSessionStorageFailed',
    });
  });

  it('keeps a granted adoption 503 and survives a throwing reporter', async () => {
    const harness = createHarness();
    const failure = {
      kind: 'retryable',
      stage: 'session-confirmation',
      reason: 'server-unavailable',
      diagnostics: { error: new Error('503'), status: 503 },
    } satisfies AuthAdapterFailure;
    harness.answerStorageAccess({ attempted: true, granted: true });
    harness.respondOnce('embed-sync', async () => ({ kind: 'failure', failure }));
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    const { facade, results, failures } = startFacade(harness, 'wiki-iframe', { reporterThrows: true });
    await loginThroughEmbedPopup(harness, facade);

    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow).toMatchObject({
      continuation: 'confirm-session', noticeKey: 'serviceUnavailable',
    });
    expect(failures).toEqual([failure]);
    expect(harness.requests('embed-bootstrap')).toEqual([]);
    expect(reportError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      message: 'Browser Auth failure reporter threw',
      cause: expect.objectContaining({ message: 'reporter failed' }),
    }));
  });

  it('keeps failed manual confirmation bounded by the original login deadline', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.answerStorageAccess({ attempted: true, granted: false });
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');
    await settle();
    await advance(60_000);
    facade.continueLogin();
    await settle();
    facade.continueLogin();
    await settle();
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow.continuation).toBe('confirm-session');
    await advance(AUTH_ATTEMPT_TIMEOUT_MS - 60_000);
    expect(results).toMatchObject([{ kind: 'failure', failure: { reason: 'deadline-exceeded' } }]);
    facade.continueLogin();
    expect(harness.navigationsOf('login-form')).toHaveLength(1);
  });

  it('reports a manual confirmation that threw and keeps the login open', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.answerStorageAccess({ attempted: true, granted: false });
    const { facade, results, failures } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');
    await settle();
    facade.continueLogin();
    await settle();
    const bug = new TypeError('storage access broke');
    harness.respondOnce('storage-access', async () => { throw bug; });
    facade.continueLogin();
    await settle();

    expect(failures).toEqual([expect.objectContaining({ stage: 'session-confirmation', diagnostics: { error: bug } })]);
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow).toMatchObject({
      continuation: 'confirm-session', noticeKey: 'sessionUnconfirmed',
    });
  });

  it('uses the verified external-browser capability without requesting Storage Access', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.sessionAfter('external-poll');
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt', { returnTo: '/embed/applause' });
    await settle();
    await advance(500);
    await settle();

    expect(harness.requests('storage-access')).toEqual([]);
    expect(harness.requests('external-create')).toHaveLength(1);
    expect(harness.navigations).toEqual([
      { kind: 'external-browser', bridge: EXTERNAL_BRIDGE, href: EXTERNAL_AUTH_START_URL },
    ]);
    expect(harness.requests('external-poll').map(([attemptId, pollSecret]) => [attemptId, pollSecret]))
      .toEqual([['a'.repeat(32), 's'.repeat(43)]]);
    expect(results[0]).toMatchObject({
      kind: 'authenticated',
    });
  });

  it('keeps polling an external attempt through a retryable poll failure', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.sessionAfter('external-poll');
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.respondOnce('external-poll', async () => ({ kind: 'failure', failure: POLL_UNAVAILABLE }));
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt', { returnTo: '/embed/applause' });
    await advance(500 + 1_000);
    await settle();

    expect(harness.requests('external-poll')).toHaveLength(2);
    expect(results).toMatchObject([{ kind: 'authenticated' }]);
  });

  it.each([
    { draw: 0, nextPollAt: 500 + 500 },
    { draw: 0.999, nextPollAt: 500 + 1_000 },
  ])('waits between half and all of the backoff before the next poll (draw $draw)', async ({ draw, nextPollAt }) => {
    vi.spyOn(Math, 'random').mockReturnValue(draw);
    const harness = createHarness();
    harness.signOut();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.fail('external-poll', POLL_UNAVAILABLE);
    const { facade } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt', { returnTo: '/embed/applause' });
    await settle();
    await advance(nextPollAt - 1);
    expect(harness.requests('external-poll')).toHaveLength(1);
    await advance(1);
    expect(harness.requests('external-poll')).toHaveLength(2);
  });

  it('ends an external attempt at once on a terminal poll failure', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.fail('external-poll', { kind: 'terminal', stage: 'result-poll', reason: 'unauthorized' });
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt', { returnTo: '/embed/applause' });
    await advance(500 + 2_000);
    await settle();

    expect(harness.requests('external-poll')).toHaveLength(1);
    expect(results).toMatchObject([{ kind: 'failure', failure: { kind: 'terminal', reason: 'unauthorized' } }]);
  });

  it('reports the outstanding poll failure when an outage outlasts the external attempt', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.fail('external-poll', POLL_UNAVAILABLE);
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt', { returnTo: '/embed/applause' });
    await advance(AUTH_ATTEMPT_TIMEOUT_MS);
    await settle();

    expect(harness.requests('external-poll').length).toBeGreaterThan(1);
    expect(results).toEqual([expect.objectContaining({ kind: 'failure', failure: POLL_UNAVAILABLE })]);
  });

  it('cancels the active generation and ignores its late popup result', async () => {
    const harness = createHarness();
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');

    facade.cancelLogin();
    harness.completePopup({ surface: 'embed', grant: 'late-grant' });
    await settle();

    expect(facade.getSnapshot().flow.continuation).toBeUndefined();
    expect(harness.requests('embed-bootstrap')).toEqual([]);
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow.phase).toBe('cancelled');
  });

  it('terminates an embed attempt at its deadline and rejects later success', async () => {
    const harness = createHarness();
    harness.signOut();
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');

    await advance(AUTH_ATTEMPT_TIMEOUT_MS);
    await settle();

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        kind: 'retryable',
        stage: 'result-poll',
        reason: 'deadline-exceeded',
      },
    });
    expect(facade.getSnapshot().flow.continuation).toBeUndefined();

    harness.completePopup({ surface: 'embed', grant: 'too-late' });
    await settle();
    expect(results).toHaveLength(1);
  });

  it('submits Cookie login inside a granted native Storage Access callback before network work', async () => {
    const harness = createHarness();
    const events: string[] = [];
    const ports: BrowserAuthPorts = {
      ...harness.ports,
      storageAccess: {
        query: async () => false,
        request(onResult) {
          const storage = { attempted: true, granted: true };
          events.push('grant');
          onResult?.(storage);
          events.push('return');
          return Promise.resolve(storage);
        },
      },
      navigation: {
        ...harness.ports.navigation,
        submitLoginForm() { events.push('navigate'); return true; },
      },
    };
    const facade = createBrowserAuthFacade({ surface: 'wiki-iframe', ports });
    facade.startLogin('settings', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    expect(events).toEqual(['grant', 'navigate', 'return']);
    expect(harness.requests('embed-probe')).toEqual([]);
    facade.cancelLogin();
  });

  it('gives the user time to answer Storage Access before starting the network deadline', async () => {
    const harness = createHarness();
    const permission = harness.hold('storage-access');
    harness.signOut();
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('settings', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
    await advance(20_000);
    expect(results).toEqual([]);
    permission.resolve({ attempted: true, granted: true });
    await settle();
    harness.signIn();
    facade.continueLogin();
    await settle();
    expect(results[0]).toMatchObject({ kind: 'authenticated', intent: 'settings' });
  });

  it('cancels a pending Storage Access grant before it can navigate a replaced login', async () => {
    const harness = createHarness();
    const storage = harness.hold('storage-access');
    const { facade } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt');
    facade.cancelLogin();
    storage.resolve({ attempted: true, granted: true });
    await settle();
    expect(harness.navigationsOf('login-form')).toEqual([]);
    expect(facade.getSnapshot().flow.phase).toBe('cancelled');
  });
});
