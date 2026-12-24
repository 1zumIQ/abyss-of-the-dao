import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import type { AuthAdapterFailure } from './types';
import {
  AUTHENTICATED_SESSION,
  AUTH_ATTEMPT_TIMEOUT_MS,
  EXTERNAL_AUTH_START_URL,
  EXTERNAL_BRIDGE,
  REPLACEMENT_SESSION,
  WORKSHOP_EXTERNAL_AUTH_START_URL,
  createHarness,
  startFacade,
  stopStartedFacades,
  advance,
  settle,
  success,
  startAuthTestClock,
  stopAuthTestClock,
} from './__fixtures__/browser-auth-fake';

const POLL_UNAVAILABLE = {
  kind: 'retryable', stage: 'result-poll', reason: 'server-unavailable',
} as const satisfies AuthAdapterFailure;

const RETURN_TO = '/embed/applause';

/** Starts an embed login and takes it through Discord: the sign-in click, the authorization click, the result. */
async function authorizeThroughDiscord(
  facade: ReturnType<typeof startFacade>['facade'],
): Promise<void> {
  facade.startLogin('prompt', { returnTo: RETURN_TO });
  await settle();
  facade.continueLogin();
  await advance(500);
  await settle();
}

/** A frame whose browser refused Storage Access and keeps no partitioned Cookie of its own. */
function createIsolatedEmbed() {
  const harness = createHarness();
  harness.signOut();
  harness.requireStorageAccess();
  harness.blockEmbedCookies();
  harness.answerStorageAccess({ attempted: true, granted: false });
  harness.sessionAfter('external-poll');
  return harness;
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

  it('leaves a disposable page at once with one native POST', () => {
    const harness = createHarness();
    const { facade } = startFacade(harness);
    facade.startLogin('settings');
    expect(harness.navigations).toMatchObject([{ kind: 'login-form', request: { mode: 'redirect', surface: 'settings' } }]);
    expect(harness.requests('embed-probe')).toEqual([]);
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
  ] as const)('returns a $surface redirect to its page ($consumerPolicyId)', async ({
    surface, intent, returnTo, expectedReturnTo, consumerPolicyId,
  }) => {
    const harness = createHarness();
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

  it('reports a refused form submission without claiming a redirect', () => {
    const harness = createHarness();
    harness.blockNavigation();
    const { facade, results } = startFacade(harness, 'workshop-top-level');
    facade.startLogin('prompt', { returnTo: '/workshop/dashboard' });
    expect(results).toMatchObject([{ kind: 'failure', failure: { reason: 'navigation-unavailable' } }]);
  });

  it('signs a live top-level page in beside it, without Storage Access or a form', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.sessionAfter('external-poll');
    const { facade, results } = startFacade(harness, 'workshop-top-level');
    facade.startLogin('settings', { returnTo: '/workshop/drafts/active', preserveDocument: true });
    await settle();
    expect(harness.navigations).toEqual([]);
    expect(facade.getSnapshot().flow.continuation).toBe('authorize');

    facade.continueLogin();
    await advance(500);
    await settle();

    expect(harness.navigations).toEqual([{ kind: 'auth-attempt', href: WORKSHOP_EXTERNAL_AUTH_START_URL }]);
    expect(harness.pendingRedirects).toEqual([]);
    expect(harness.requests('storage-access')).toEqual([]);
    expect(results).toMatchObject([{ kind: 'authenticated', intent: 'settings' }]);
  });

  it('keeps the attempt that a repeated prompt click finds', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.hang('external-poll');
    const { facade } = startFacade(harness, 'wiki-iframe');
    const options = { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID, returnTo: RETURN_TO };
    facade.startLogin('prompt', options);
    facade.startLogin('prompt', options);
    await settle();
    expect(facade.getSnapshot().flow.continuation).toBe('authorize');
    facade.continueLogin();
    facade.continueLogin();
    await settle();
    expect(harness.navigations).toEqual([{ kind: 'auth-attempt', href: EXTERNAL_AUTH_START_URL }]);
    expect(harness.requests('embed-probe')).toHaveLength(1);
    expect(facade.getSnapshot().flow.phase).toBe('waiting-result');
  });

  it('avoids Discord when Storage Access opens a session that already exists', async () => {
    const harness = createHarness();
    harness.requireStorageAccess();
    harness.blockEmbedCookies();
    harness.answerStorageAccess({ attempted: true, granted: true });
    const { facade, results } = startFacade(harness, 'wiki-iframe', { adoptGrantedStorageAccessOnStart: false });
    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID, returnTo: RETURN_TO });
    await settle();
    expect(results).toMatchObject([{ kind: 'authenticated' }]);
    expect(harness.requests('embed-sync')).toHaveLength(1);
    expect(harness.requests('external-create')).toEqual([]);
    expect(harness.navigations).toEqual([]);
  });

  it('signs in through granted Storage Access where a partitioned Cookie cannot return', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.requireStorageAccess();
    harness.blockEmbedCookies();
    harness.answerStorageAccess({ attempted: true, granted: true });
    harness.sessionAfter('external-poll');
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID, returnTo: RETURN_TO });
    await settle();
    facade.continueLogin();
    await advance(500);
    await settle();
    expect(results).toMatchObject([{ kind: 'authenticated' }]);
    expect(harness.requests('dpop-create')).toEqual([]);
    expect(harness.requests('embed-sync')).toHaveLength(1);
  });

  it('signs in through a partitioned Cookie where Storage Access is refused', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.answerStorageAccess({ attempted: true, granted: false });
    harness.sessionAfter('external-poll');
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    await authorizeThroughDiscord(facade);
    expect(results).toMatchObject([{ kind: 'authenticated' }]);
    expect(harness.requests('embed-sync')).toEqual([]);
    expect(harness.requests('storage-access')).toHaveLength(1);
  });

  it('asks for access on the returning click and adopts the session Discord established', async () => {
    const harness = createIsolatedEmbed();
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    await authorizeThroughDiscord(facade);
    // The callback signed the browser in, but this frame cannot read it yet.
    expect(results).toEqual([]);
    expect(facade.getSnapshot()).toMatchObject({
      status: 'unauthenticated',
      flow: { phase: 'verifying-session', continuation: 'confirm-session', noticeKey: 'sessionNotReceived' },
    });

    // A second refusal keeps the same signed-in browser waiting.
    facade.continueLogin();
    await settle();
    expect(facade.getSnapshot().flow.continuation).toBe('confirm-session');

    harness.answerStorageAccess({ attempted: true, granted: true });
    facade.continueLogin();
    await settle();
    expect(results).toMatchObject([{ kind: 'authenticated' }]);
    expect(harness.requests('embed-sync')).toHaveLength(1);
    expect(harness.requests('external-create')).toHaveLength(1);
    expect(harness.requests('external-poll')).toHaveLength(1);
    expect(harness.navigations).toHaveLength(1);
    expect(harness.requests('dpop-create')).toEqual([]);
  });

  it('confirms again after a server failure without polling or authorizing again', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.sessionAfter('external-poll');
    const failure = {
      kind: 'retryable', stage: 'session-confirmation', reason: 'server-unavailable',
      diagnostics: { error: new Error('503'), status: 503 },
    } satisfies AuthAdapterFailure;
    const { facade, results, failures } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt', { returnTo: RETURN_TO });
    await settle();
    harness.respondOnce('session', async () => ({ kind: 'failure', failure }));
    facade.continueLogin();
    await advance(500);
    await settle();
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow).toMatchObject({ continuation: 'confirm-session', noticeKey: 'serviceUnavailable' });
    expect(failures).toHaveLength(1);

    facade.continueLogin();
    await settle();
    expect(results).toMatchObject([{ kind: 'authenticated' }]);
    expect(harness.requests('external-poll')).toHaveLength(1);
    expect(harness.navigations).toHaveLength(1);
    expect(failures).toHaveLength(1);
  });

  it('keeps a failed fallback write open for another click and survives a throwing reporter', async () => {
    const harness = createIsolatedEmbed();
    harness.answerStorageAccess({ attempted: true, granted: true });
    const failure = {
      kind: 'retryable', stage: 'credential-establishment', reason: 'server-unavailable',
      diagnostics: { error: new Error('503'), status: 503 },
    } satisfies AuthAdapterFailure;
    harness.respondOnce('embed-sync', async () => ({ kind: 'failure', failure }));
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    const { facade, results, failures } = startFacade(harness, 'wiki-iframe', { reporterThrows: true });
    await authorizeThroughDiscord(facade);

    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow).toMatchObject({ continuation: 'confirm-session', noticeKey: 'serviceUnavailable' });
    expect(failures).toEqual([failure]);
    expect(reportError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      message: 'Browser Auth failure reporter threw',
      cause: expect.objectContaining({ message: 'reporter failed' }),
    }));

    facade.continueLogin();
    await settle();
    expect(results).toMatchObject([{ kind: 'authenticated' }]);
  });

  it('fails a completed sign-in whose session no click could make readable', async () => {
    const harness = createHarness();
    harness.signOut();
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    await authorizeThroughDiscord(facade);
    expect(results).toMatchObject([{
      kind: 'failure', failure: { stage: 'session-confirmation', reason: 'cookie-missing' },
    }]);
    expect(harness.requests('dpop-create')).toEqual([]);
  });

  it('ends an unanswered confirmation at its deadline', async () => {
    const harness = createIsolatedEmbed();
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    await authorizeThroughDiscord(facade);
    await advance(AUTH_ATTEMPT_TIMEOUT_MS);
    expect(results).toMatchObject([{
      kind: 'failure', failure: { stage: 'session-confirmation', reason: 'deadline-exceeded' },
    }]);
    facade.continueLogin();
    await settle();
    expect(harness.requests('storage-access')).toHaveLength(1);
  });

  it('fails with the cause of a confirmation click that threw', async () => {
    const harness = createIsolatedEmbed();
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    await authorizeThroughDiscord(facade);
    const bug = new TypeError('storage access broke');
    harness.respondOnce('storage-access', async () => { throw bug; });
    facade.continueLogin();
    await settle();
    expect(results).toMatchObject([{ kind: 'failure', failure: { diagnostics: { error: bug } } }]);
  });

  it.each(['replacement login', 'logout'] as const)('does not commit a late adoption over a %s', async (ending) => {
    const harness = createIsolatedEmbed();
    const { facade, results } = startFacade(harness, 'wiki-iframe', { adoptGrantedStorageAccessOnStart: false });
    await authorizeThroughDiscord(facade);
    harness.answerStorageAccess({ attempted: true, granted: true });
    const adopted = harness.hold('session');
    facade.continueLogin();
    await settle();
    expect(adopted.requested).toBe(true);

    if (ending === 'logout') {
      await expect(facade.logout()).resolves.toEqual({ kind: 'success' });
    } else {
      harness.signIn(REPLACEMENT_SESSION);
      facade.startLogin('settings', { returnTo: RETURN_TO });
      await settle();
    }
    adopted.resolve(success(AUTHENTICATED_SESSION));
    await settle();

    if (ending === 'logout') {
      expect(results).toEqual([]);
      expect(facade.getSnapshot().status).toBe('unauthenticated');
      expect(harness.requests('embed-sync')).toEqual([]);
    } else {
      expect(results).toMatchObject([{ kind: 'authenticated', intent: 'settings', session: REPLACEMENT_SESSION }]);
      expect(facade.getSnapshot().session).toEqual(REPLACEMENT_SESSION);
    }
  });

  it('starts a fresh attempt after Discord\'s callback failed', async () => {
    // #1087: Discord's token endpoint answered 500.
    const harness = createHarness();
    harness.signOut();
    harness.respondOnce('external-poll', async () => success({ status: 'failed' }));
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt', { returnTo: RETURN_TO });
    await settle();
    const sessionReads = harness.requests('session').length;
    facade.continueLogin();
    await advance(500);
    await settle();
    expect(facade.getSnapshot().flow.phase).toBe('failed');
    expect(results).toMatchObject([{
      kind: 'failure', failure: { kind: 'terminal', stage: 'oauth-callback', reason: 'invalid-credential' },
    }]);
    expect(harness.requests('session')).toHaveLength(sessionReads);

    facade.startLogin('prompt', { returnTo: RETURN_TO });
    await settle();
    expect(facade.getSnapshot().flow.continuation).toBe('authorize');
    expect(harness.requests('external-create')).toHaveLength(2);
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

  it('uses the verified external-browser capability without requesting Storage Access', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.sessionAfter('external-poll');
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt', { returnTo: RETURN_TO });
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

    facade.startLogin('prompt', { returnTo: RETURN_TO });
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

    facade.startLogin('prompt', { returnTo: RETURN_TO });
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

    facade.startLogin('prompt', { returnTo: RETURN_TO });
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

    facade.startLogin('prompt', { returnTo: RETURN_TO });
    await advance(AUTH_ATTEMPT_TIMEOUT_MS);
    await settle();

    expect(harness.requests('external-poll').length).toBeGreaterThan(1);
    expect(results).toEqual([expect.objectContaining({ kind: 'failure', failure: POLL_UNAVAILABLE })]);
  });

  it('ignores a result that arrives after the login was cancelled', async () => {
    const harness = createHarness();
    harness.signOut();
    const polled = harness.hold('external-poll');
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    await authorizeThroughDiscord(facade);
    const sessionReads = harness.requests('session').length;

    facade.cancelLogin();
    expect(polled.signal?.aborted).toBe(true);
    harness.signIn();
    polled.resolve(success({ status: 'succeeded' }));
    await settle();

    expect(harness.requests('session')).toHaveLength(sessionReads);
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow).toMatchObject({ phase: 'cancelled' });
  });

  it('gives the user time to answer Storage Access before starting the network deadline', async () => {
    const harness = createHarness();
    const permission = harness.hold('storage-access');
    const { facade, results } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('settings', { returnTo: RETURN_TO });
    // The request belongs to the click, before anything asynchronous.
    expect(permission.requested).toBe(true);
    await advance(20_000);
    expect(results).toEqual([]);
    expect(harness.requests('session')).toEqual([]);
    permission.resolve({ attempted: true, granted: true });
    await settle();
    expect(results).toMatchObject([{ kind: 'authenticated', intent: 'settings' }]);
  });

  it('stops at a Storage Access grant that arrives after the login was cancelled', async () => {
    const harness = createHarness();
    const storage = harness.hold('storage-access');
    const { facade } = startFacade(harness, 'wiki-iframe');
    facade.startLogin('prompt', { returnTo: RETURN_TO });
    facade.cancelLogin();
    storage.resolve({ attempted: true, granted: true });
    await settle();
    expect(harness.requests('external-create')).toEqual([]);
    expect(facade.getSnapshot().flow.phase).toBe('cancelled');
  });
});
