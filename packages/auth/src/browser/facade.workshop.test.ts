import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import {
  AUTHENTICATED_SESSION,
  AUTH_ATTEMPT_TIMEOUT_MS,
  DPOP_START_URL,
  EXTERNAL_BRIDGE,
  REPLACEMENT_SESSION,
  UNAUTHENTICATED_SESSION,
  WORKSHOP_EXTERNAL_AUTH_START_URL,
  createHarness,
  flushMicrotasks,
  startFacade,
  stopStartedFacades,
  success,
} from './__fixtures__/browser-auth-fake';

describe('browser Auth facade Workshop iframe login', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-07-23T08:00:00.000Z'));
  });

  afterEach(() => {
    stopStartedFacades();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('confirms Workshop iframe login from its actual session without a popup handle', async () => {
    const harness = createHarness();
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await vi.advanceTimersByTimeAsync(500);
    expect(results[0]).toMatchObject({ kind: 'authenticated', context: { transport: 'embed-cookie' } });
    expect(harness.requests('embed-probe')).toEqual([]);
  });

  it('restores a Storage Access login in a new Workshop document without another login gesture', async () => {
    const harness = createHarness();
    harness.requireStorageAccess();
    harness.answerStorageAccess({ attempted: true, granted: true });
    const first = startFacade(harness, 'workshop-tavern-iframe', { adoptGrantedStorageAccessOnStart: false });
    expect(await first.facade.loadSession()).toMatchObject({ kind: 'unauthenticated' });
    first.facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(first.results).toMatchObject([{ kind: 'authenticated' }]);
    first.facade.stop();

    // A fresh document loses active Storage Access while retaining server-owned fallback state.
    const nextDocument = createHarness({ sharing: harness });
    nextDocument.requireStorageAccess();
    const next = startFacade(nextDocument, 'workshop-tavern-iframe', { adoptGrantedStorageAccessOnStart: false });
    expect(await next.facade.loadSession()).toMatchObject({ kind: 'authenticated' });
    expect(next.facade.getSnapshot().status).toBe('authenticated');
    expect(harness.navigations).toEqual([]);
    expect(nextDocument.navigations).toEqual([]);
  });

  it('does not complete or start OAuth when restoring the Workshop fallback fails', async () => {
    const harness = createHarness();
    harness.answerStorageAccess({ attempted: true, granted: true });
    harness.fail('embed-sync', { kind: 'retryable', stage: 'credential-establishment', reason: 'server-unavailable' });
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe', { adoptGrantedStorageAccessOnStart: false });
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(results).toMatchObject([{
      kind: 'failure',
      failure: { kind: 'retryable', stage: 'credential-establishment', reason: 'server-unavailable' },
    }]);
    expect(harness.navigations).toEqual([]);
    expect(harness.requests('dpop-create')).toEqual([]);
  });

  it('waits for fallback persistence and returns the final authoritative Workshop session', async () => {
    const harness = createHarness();
    harness.answerStorageAccess({ attempted: false, granted: true });
    const persisted = harness.hold('embed-sync');
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe', { adoptGrantedStorageAccessOnStart: false });
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(results).toEqual([]);
    harness.signIn(REPLACEMENT_SESSION);
    persisted.resolve(success(undefined));
    await flushMicrotasks();
    expect(results).toMatchObject([{ kind: 'authenticated', session: REPLACEMENT_SESSION }]);
    expect(harness.requests('embed-probe')).toEqual([]);
  });

  it('fails closed if the Workshop session disappears after fallback persistence', async () => {
    const harness = createHarness();
    harness.answerStorageAccess({ attempted: true, granted: true });
    harness.sessionAfter('embed-sync', UNAUTHENTICATED_SESSION);
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe', { adoptGrantedStorageAccessOnStart: false });
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(results).toMatchObject([{
      kind: 'failure',
      failure: { kind: 'terminal', stage: 'session-confirmation', reason: 'cookie-missing' },
    }]);
    expect(facade.getSnapshot().status).toBe('unauthenticated');
    expect(harness.requests('embed-probe')).toEqual([]);
    expect(harness.navigationsOf('auth-attempt')).toEqual([]);
  });

  it('does not borrow another session when the final Workshop adoption read is superseded', async () => {
    const harness = createHarness();
    harness.answerStorageAccess({ attempted: true, granted: true });
    const persisted = harness.hold('embed-sync');
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe', { adoptGrantedStorageAccessOnStart: false });
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    const finalRead = harness.hold('session');
    harness.signIn(REPLACEMENT_SESSION);
    persisted.resolve(success(undefined));
    await flushMicrotasks();
    expect(results).toEqual([]);
    expect(await facade.loadSession({ force: true })).toMatchObject({
      kind: 'authenticated', session: REPLACEMENT_SESSION,
    });
    finalRead.resolve(success(AUTHENTICATED_SESSION));
    await flushMicrotasks();
    expect(results).toMatchObject([{
      kind: 'failure', failure: { reason: 'session-superseded' },
    }]);
    expect(facade.getSnapshot().session).toEqual(REPLACEMENT_SESSION);
    expect(harness.navigationsOf('auth-attempt')).toEqual([]);
  });

  it('cancels pending Workshop fallback adoption without accepting its later result', async () => {
    const harness = createHarness();
    harness.answerStorageAccess({ attempted: true, granted: true });
    const persisted = harness.hold('embed-sync');
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe', { adoptGrantedStorageAccessOnStart: false });
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(persisted.signal?.aborted).toBe(false);
    facade.cancelLogin();
    expect(persisted.signal?.aborted).toBe(true);
    persisted.resolve(success(undefined));
    await flushMicrotasks();
    expect(results).toEqual([]);
    expect(facade.getSnapshot().flow.phase).toBe('cancelled');
    expect(harness.navigationsOf('auth-attempt')).toEqual([]);
  });

  it('confirms only the replacement Workshop attempt after an older fallback write settles', async () => {
    const harness = createHarness();
    harness.answerStorageAccess({ attempted: true, granted: true });
    const oldPersistence = harness.hold('embed-sync');
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe', { adoptGrantedStorageAccessOnStart: false });
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    harness.signIn(REPLACEMENT_SESSION);
    facade.startLogin('prompt', { returnTo: '/workshop/drafts/active' });
    await flushMicrotasks();
    expect(results.some((result) => result.kind === 'authenticated')).toBe(false);
    // The older write lands last and stores the session it saw.
    harness.setFallbackSession(AUTHENTICATED_SESSION);
    oldPersistence.resolve(success(undefined));
    await flushMicrotasks();
    expect(results.filter((result) => result.kind === 'authenticated')).toMatchObject([{
      kind: 'authenticated', intent: 'prompt', session: REPLACEMENT_SESSION,
    }]);
    facade.stop();
    const nextDocument = createHarness({ sharing: harness });
    nextDocument.requireStorageAccess();
    const next = startFacade(nextDocument, 'workshop-tavern-iframe', { adoptGrantedStorageAccessOnStart: false });
    expect(await next.facade.loadSession()).toMatchObject({
      kind: 'authenticated', session: REPLACEMENT_SESSION,
    });
  });

  it('keeps an existing Workshop Cookie session without adopting ungranted primary storage', async () => {
    const harness = createHarness();
    harness.answerStorageAccess({ attempted: true, granted: false });
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe', { adoptGrantedStorageAccessOnStart: false });
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(results).toMatchObject([{ kind: 'authenticated', session: AUTHENTICATED_SESSION }]);
    expect(harness.requests('embed-sync')).toEqual([]);
    expect(harness.requests('embed-probe')).toEqual([]);
  });

  it('refuses full-session Workshop login when the embed Cookie round trip is unavailable', async () => {
    const harness = createHarness();
    harness.signOut();
    harness.blockEmbedCookies();
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');
    facade.startLogin('settings', { returnTo: '/workshop/configurations' });
    await flushMicrotasks();
    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: { kind: 'capability-unavailable', reason: 'cookie-roundtrip-missed' },
    });
    expect(harness.navigationsOf('login-form')).toEqual([]);
    expect(harness.requests('external-create')).toEqual([]);
    expect(harness.requests('dpop-create')).toEqual([]);
  });

  it.each([
    [undefined, false],
    [undefined, true],
    [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, false],
    [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, true],
    [WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, null],
  ] as const)('relays Workshop Cookie login on a fresh GET gesture (consumer: %s, storage granted: %s)', async (consumerPolicyId, storageGranted) => {
    const harness = createHarness();
    harness.answerStorageAccess({ attempted: storageGranted !== null, granted: storageGranted === true });
    harness.signOut();
    harness.sessionAfter('external-poll');
    harness.setExternalStartUrl(WORKSHOP_EXTERNAL_AUTH_START_URL);
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');

    facade.startLogin('settings', {
      returnTo: '/workshop/drafts/active',
      ...(consumerPolicyId ? { consumerPolicyId } : {}),
    });
    await flushMicrotasks();

    expect(harness.navigations).toEqual([]);
    expect(harness.requests('external-poll')).toEqual([]);
    expect(facade.getSnapshot().flow.continuation).toBe('authorize');
    facade.continueLogin();
    expect(harness.navigations).toEqual([{ kind: 'auth-attempt', href: WORKSHOP_EXTERNAL_AUTH_START_URL }]);
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    expect(results[0]).toMatchObject({
      kind: 'authenticated',
      context: { kind: 'cookie-session', transport: 'embed-cookie', authorizationClass: 'full-session' },
    });
    expect(facade.getSnapshot().session).toEqual(AUTHENTICATED_SESSION);
    expect(facade.getSnapshot().flow.continuation).toBeUndefined();
    expect(harness.requests('dpop-create')).toEqual([]);
  });

  describe.each([false, true])('exact start URL binding (URLSearchParams.size missing: %s)', (sizeMissing) => {
    beforeEach(() => {
      // Chrome/Edge before 113 have no URLSearchParams.size.
      if (sizeMissing) {
        vi.spyOn(URLSearchParams.prototype, 'size', 'get').mockReturnValue(undefined as unknown as number);
      }
    });

    async function startExternalLogin(external: boolean, startUrl: string) {
      const harness = createHarness();
      if (external) harness.setExternalBridge(EXTERNAL_BRIDGE);
      harness.signOut();
      harness.setExternalStartUrl(startUrl);
      const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');
      facade.startLogin('settings', { returnTo: '/workshop/drafts/active' });
      await flushMicrotasks();
      facade.continueLogin();
      return { facade, harness, results };
    }

    async function startDpopLogin(change: (url: URL) => void = () => {}) {
      const harness = createHarness();
      harness.signOut();
      harness.blockEmbedCookies();
      // A server answering with a start URL outside the attempt's binding.
      harness.respond('dpop-create', async (attempt) => {
        const url = new URL(`https://wiki.example/api/auth/discord/start?mode=dpop&attemptId=${attempt.data.attemptId}`);
        change(url);
        return success({
          attempt, pollSecret: 'p'.repeat(43),
          expiresAt: new Date(Date.now() + AUTH_ATTEMPT_TIMEOUT_MS).toISOString(),
          startUrl: url.href,
        });
      });
      const { facade, results } = startFacade(harness, 'wiki-iframe');
      facade.startLogin('prompt', { consumerPolicyId: WIKI_APPLAUSE_CONSUMER_POLICY_ID });
      await flushMicrotasks();
      facade.continueLogin();
      return { facade, harness, results };
    }

    it.each([false, true])('continues an exact external start URL (bridge: %s)', async (external) => {
      const { harness, results } = await startExternalLogin(external, WORKSHOP_EXTERNAL_AUTH_START_URL);

      expect(results).toEqual([]);
      expect(harness.navigations).toEqual([external
        ? { kind: 'external-browser', bridge: EXTERNAL_BRIDGE, href: WORKSHOP_EXTERNAL_AUTH_START_URL }
        : { kind: 'auth-attempt', href: WORKSHOP_EXTERNAL_AUTH_START_URL }]);
    });

    it.each([false, true])('rejects an external start URL outside the exact request binding (bridge: %s)', async (external) => {
      const changes = [
        (url: URL) => { url.hostname = 'other.example'; },
        (url: URL) => { url.username = 'user'; },
        (url: URL) => { url.password = 'secret'; },
        (url: URL) => { url.hash = 'fragment'; },
        (url: URL) => { url.pathname = '/api/auth/discord/callback'; },
        (url: URL) => { url.searchParams.set('mode', 'dpop'); },
        (url: URL) => { url.searchParams.set('surface', 'settings'); },
        (url: URL) => { url.searchParams.set('attemptId', 'b'.repeat(32)); },
        (url: URL) => { url.searchParams.set('returnTo', '/workshop/dashboard'); },
        (url: URL) => { url.searchParams.delete('returnTo'); },
        (url: URL) => { url.searchParams.append('attemptId', 'a'.repeat(32)); },
        (url: URL) => { url.searchParams.append('mode', 'external'); },
        (url: URL) => { url.searchParams.append('surface', 'embed'); },
        (url: URL) => { url.searchParams.append('returnTo', '/workshop/drafts/active'); },
        (url: URL) => { url.searchParams.set('extra', 'value'); },
      ];
      for (const change of changes) {
        const url = new URL(WORKSHOP_EXTERNAL_AUTH_START_URL);
        change(url);
        const { facade, harness, results } = await startExternalLogin(external, url.href);
        expect(results[0]).toMatchObject({
          kind: 'failure',
          failure: { stage: 'attempt-create', reason: 'unauthorized' },
        });
        expect(harness.navigationsOf('external-browser')).toEqual([]);
        expect(harness.navigationsOf('auth-attempt')).toEqual([]);
        expect(harness.navigationsOf('login-form')).toEqual([]);
        facade.stop();
      }
    });

    it('continues an exact DPoP start URL', async () => {
      const { harness, results } = await startDpopLogin();

      expect(results).toEqual([]);
      expect(harness.navigations).toEqual([{ kind: 'auth-attempt', href: DPOP_START_URL }]);
    });

    it('rejects a DPoP start URL outside the exact request binding', async () => {
      const changes = [
        (url: URL) => { url.hostname = 'other.example'; },
        (url: URL) => { url.username = 'user'; },
        (url: URL) => { url.password = 'secret'; },
        (url: URL) => { url.hash = 'fragment'; },
        (url: URL) => { url.pathname = '/api/auth/discord/callback'; },
        (url: URL) => { url.searchParams.set('mode', 'external'); },
        (url: URL) => { url.searchParams.set('attemptId', 'b'.repeat(32)); },
        (url: URL) => { url.searchParams.delete('mode'); },
        (url: URL) => { url.searchParams.append('attemptId', 'r'.repeat(32)); },
        (url: URL) => { url.searchParams.append('mode', 'dpop'); },
        (url: URL) => { url.searchParams.set('surface', 'embed'); },
      ];
      for (const change of changes) {
        const { facade, harness, results } = await startDpopLogin(change);
        expect(results[0]).toMatchObject({
          kind: 'failure',
          failure: { stage: 'attempt-create', reason: 'invalid-credential' },
        });
        expect(harness.navigationsOf('auth-attempt')).toEqual([]);
        expect(harness.requests('dpop-poll')).toEqual([]);
        facade.stop();
      }
    });
  });

  it.each(['cancel', 'replace', 'deadline'] as const)('does not navigate a prepared Workshop relay after %s', async (ending) => {
    const harness = createHarness();
    harness.signOut();
    harness.setExternalStartUrl(WORKSHOP_EXTERNAL_AUTH_START_URL);
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');
    facade.startLogin('settings', { returnTo: '/workshop/drafts/active' });
    await flushMicrotasks();
    expect(facade.getSnapshot().flow.continuation).toBe('authorize');
    if (ending === 'cancel') facade.cancelLogin();
    else if (ending === 'replace') {
      harness.signIn();
      facade.startLogin('settings', { returnTo: '/workshop/dashboard' });
      await flushMicrotasks();
    } else await vi.advanceTimersByTimeAsync(AUTH_ATTEMPT_TIMEOUT_MS);
    facade.continueLogin();
    expect(harness.navigationsOf('auth-attempt')).toEqual([]);
    expect(harness.requests('external-poll')).toEqual([]);
    expect(harness.navigationsOf('login-form')).toEqual([]);
    expect(facade.getSnapshot().flow.continuation).toBeUndefined();
    if (ending === 'deadline') expect(results[0]).toMatchObject({
      kind: 'failure', failure: { reason: 'deadline-exceeded' },
    });
  });

  it('requires a fresh iframe session after relay success and rejects a late earlier read', async () => {
    const harness = createHarness();
    const oldSession = harness.hold('session');
    harness.signOut();
    harness.setExternalStartUrl(WORKSHOP_EXTERNAL_AUTH_START_URL);
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');
    const earlierLoad = facade.loadSession();
    facade.startLogin('settings', { returnTo: '/workshop/drafts/active' });
    await flushMicrotasks();
    facade.continueLogin();
    await vi.advanceTimersByTimeAsync(500);
    oldSession.resolve(success(AUTHENTICATED_SESSION));
    await earlierLoad;
    await flushMicrotasks();
    expect(results[0]).toMatchObject({ kind: 'failure', failure: { stage: 'session-confirmation' } });
    expect(facade.getSnapshot().session).toBeUndefined();
    expect(facade.getSnapshot().status).toBe('unauthenticated');
  });

  it.each([
    { refreshed: AUTHENTICATED_SESSION, expected: { kind: 'authenticated' } },
    { refreshed: REPLACEMENT_SESSION, expected: { kind: 'failure', failure: { reason: 'session-superseded' } } },
  ])('keeps relay login only when a concurrent refresh confirms the same session ($refreshed.sessionKey)', async ({
    refreshed, expected,
  }) => {
    const harness = createHarness();
    harness.signOut();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    const { facade, results } = startFacade(harness, 'wiki-iframe');

    facade.startLogin('prompt', { returnTo: '/embed/applause' });
    await flushMicrotasks();
    // OAuth completes; its confirmation read stalls while a refresh reads `refreshed`.
    const confirmation = harness.hold('session');
    harness.signIn(refreshed);
    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();
    expect(facade.getSnapshot().flow.phase).toBe('verifying-session');
    harness.emitSessionBroadcast();
    await flushMicrotasks();
    confirmation.resolve(success(AUTHENTICATED_SESSION));
    await flushMicrotasks();

    expect(results).toMatchObject([expected]);
    expect(facade.getSnapshot().session?.sessionKey).toBe(refreshed.sessionKey);
  });

  it('uses the verified external relay after the Workshop Cookie preflight without reserving a popup', async () => {
    const harness = createHarness();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.signOut();
    harness.sessionAfter('external-poll');
    harness.setExternalStartUrl(WORKSHOP_EXTERNAL_AUTH_START_URL);
    const { facade, results } = startFacade(
      harness,
      'workshop-tavern-iframe',
    );

    facade.startLogin('settings', { returnTo: '/workshop/drafts/active' });
    await flushMicrotasks();

    expect(harness.requests('session')).toHaveLength(1);
    expect(harness.requests('embed-probe')).toHaveLength(1);
    expect(harness.requests('external-create').map(([returnTo, legalVersion]) => ({ returnTo, legalVersion })))
      .toEqual([{ returnTo: '/workshop/drafts/active', legalVersion: DAOYUAN_WIKI_LEGAL_VERSION }]);
    expect(harness.navigations).toEqual([
      { kind: 'external-browser', bridge: EXTERNAL_BRIDGE, href: WORKSHOP_EXTERNAL_AUTH_START_URL },
    ]);

    await vi.advanceTimersByTimeAsync(500);
    await flushMicrotasks();

    expect(harness.requests('external-poll')).toHaveLength(1);
    expect(results[0]).toMatchObject({
      kind: 'authenticated',
      context: {
        transport: 'embed-cookie',
        authorizationClass: 'full-session',
      },
    });
  });

  it('ends a system-browser attempt when the host reports that its opener failed', async () => {
    const harness = createHarness();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.signOut();
    harness.setExternalStartUrl(WORKSHOP_EXTERNAL_AUTH_START_URL);
    const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');

    facade.startLogin('settings', { returnTo: '/workshop/drafts/active' });
    await flushMicrotasks();
    expect(harness.navigations).toEqual([
      { kind: 'external-browser', bridge: EXTERNAL_BRIDGE, href: WORKSHOP_EXTERNAL_AUTH_START_URL },
    ]);
    harness.reportHostOpenFailure();
    await flushMicrotasks();

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: { stage: 'navigation', reason: 'navigation-unavailable' },
    });
    expect(harness.openFailureListenerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(500);
    expect(harness.requests('external-poll')).toEqual([]);
  });

  it('stops a relayed Workshop login before OAuth when the embed Cookie probe fails', async () => {
    const harness = createHarness();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.signOut();
    harness.blockEmbedCookies();
    const { facade, results } = startFacade(
      harness,
      'workshop-tavern-iframe',
    );

    facade.startLogin('settings', { returnTo: '/workshop/dashboard' });
    await flushMicrotasks();

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'cookie-roundtrip-missed',
      },
    });
    expect(harness.navigations).toEqual([]);
    expect(harness.requests('external-create')).toEqual([]);
  });

  it('does not fall back to a Workshop popup after a verified external attempt fails', async () => {
    const harness = createHarness();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.signOut();
    harness.fail('external-create', { kind: 'terminal', stage: 'attempt-create', reason: 'unauthorized' });
    const { facade, results } = startFacade(
      harness,
      'workshop-tavern-iframe',
    );

    facade.startLogin('settings', { returnTo: '/workshop/dashboard' });
    await flushMicrotasks();

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        stage: 'attempt-create',
        reason: 'unauthorized',
      },
    });
    expect(harness.navigationsOf('login-form')).toEqual([]);
  });

  it('stops before OAuth on explicit Cookie unavailability and does not cache it', async () => {
    const harness = createHarness();
    harness.setExternalBridge(EXTERNAL_BRIDGE);
    harness.signOut();
    harness.blockEmbedCookies();
    const { facade, results } = startFacade(
      harness,
      'workshop-tavern-iframe',
    );

    facade.startLogin('settings', { returnTo: '/workshop/dashboard' });
    await flushMicrotasks();

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        kind: 'capability-unavailable',
        reason: 'cookie-roundtrip-missed',
      },
      presentation: {
        actions: ['open-top-level-workshop'],
      },
    });
    expect(harness.navigationsOf('login-form')).toEqual([]);
    expect(facade.getSnapshot().flow.continuation).toBeUndefined();

    harness.popup.closed = false;
    facade.startLogin('settings', { returnTo: '/workshop/dashboard' });
    await flushMicrotasks();

    expect(harness.requests('embed-probe')).toHaveLength(2);
    expect(results).toHaveLength(2);
  });

  it.each([
    { kind: 'retryable', stage: 'capability-probe', reason: 'network' },
    { kind: 'retryable', stage: 'capability-probe', reason: 'deadline-exceeded' },
    { kind: 'terminal', stage: 'capability-probe', reason: 'unsupported-schema' },
    { kind: 'terminal', stage: 'capability-probe', reason: 'unexpected-http-status', status: 403 },
  ] as const)('preserves $reason probe failures for full and consumer login', async (failure) => {
    for (const [consumer, external] of [[false, true], [true, true], [true, false]]) {
      const harness = createHarness();
      if (external) harness.setExternalBridge(EXTERNAL_BRIDGE);
      harness.signOut();
      harness.fail('embed-probe', failure);
      const { facade, results } = startFacade(harness, 'workshop-tavern-iframe');
      if (consumer) {
        facade.startLogin('prompt', {
          consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
          returnTo: '/workshop/configurations',
        });
      } else {
        facade.startLogin('settings', { returnTo: '/workshop/dashboard' });
      }
      await flushMicrotasks();

      expect(results).toMatchObject([{ kind: 'failure', failure }]);
      expect(harness.requests('dpop-create')).toEqual([]);
      expect(harness.navigations).toEqual([]);
      facade.stop();
    }
  });

  it('rejects a Workshop returnTo outside the constrained route tree', () => {
    const harness = createHarness();
    const { facade, results } = startFacade(harness, 'workshop-top-level');

    facade.startLogin('settings', { returnTo: '/api/auth/logout' });

    expect(results[0]).toMatchObject({
      kind: 'failure',
      failure: {
        stage: 'navigation',
        reason: 'invalid-request',
      },
    });
    expect(harness.navigationsOf('login-form')).toEqual([]);
  });
});
