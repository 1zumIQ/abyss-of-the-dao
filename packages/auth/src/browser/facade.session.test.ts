import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  AUTH_REDIRECT_RESULT_TYPE,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import {
  AUTHENTICATED_SESSION,
  REPLACEMENT_SESSION,
  UNAUTHENTICATED_SESSION,
  createHarness,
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

describe('browser Auth facade session reads and logout', () => {
  beforeEach(async () => {
    await startAuthTestClock('2026-07-23T08:00:00.000Z');
  });

  afterEach(async () => {
    stopStartedFacades();
    await stopAuthTestClock();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('revalidates an authenticated embed only when it returns visible', async () => {
    const harness = createHarness();
    const { facade } = startFacade(harness, 'wiki-iframe');
    await facade.loadSession();
    harness.signIn(REPLACEMENT_SESSION);

    harness.setVisible(false);
    harness.emitVisible();
    await settle();
    expect(facade.getSnapshot().session?.sessionKey).toBe(AUTHENTICATED_SESSION.sessionKey);

    harness.setVisible(true);
    harness.emitVisible();
    await settle();
    expect(facade.getSnapshot().session?.sessionKey)
      .toBe(REPLACEMENT_SESSION.sessionKey);
  });

  describe('a session read rejected before any response (#1085)', () => {
    const network = {
      kind: 'retryable',
      stage: 'session-confirmation',
      reason: 'network',
      diagnostics: { error: new TypeError('Failed to fetch'), request: { endpoint: '/session', elapsedMs: 487, pageHidden: false } },
    } as const;
    /** The failure as the facade reports it: with what the page knew before the read. */
    const reported = <Failure extends { diagnostics: object }>(
      failure: Failure,
      sessionBefore: 'authenticated' | 'anonymous' | 'unknown',
    ) => ({ ...failure, diagnostics: { ...failure.diagnostics, sessionBefore } });

    it('keeps an embed signed in when its ambient refresh fails and confirms it on the next return', async () => {
      const harness = createHarness();
      const { facade, failures } = startFacade(harness, 'wiki-iframe', { adoptGrantedStorageAccessOnStart: false });
      await facade.loadSession();
      const reads = harness.requests('session').length;

      // A1: focus or visibility starts the refresh; the connection fails.
      harness.respondOnce('session', async () => ({ kind: 'failure', failure: network }));
      harness.emitVisible();
      await settle();

      expect(harness.requests('session')).toHaveLength(reads + 1);
      expect(failures).toEqual([reported(network, 'authenticated')]);
      // The failure is reported, and the account stays shown: no sign-out.
      expect(facade.getSnapshot()).toMatchObject({ status: 'error', session: AUTHENTICATED_SESSION });
      await expect(facade.requireSession()).resolves.toMatchObject({ kind: 'authenticated', session: AUTHENTICATED_SESSION });

      harness.emitVisible();
      await settle();
      expect(harness.requests('session')).toHaveLength(reads + 2);
      expect(facade.getSnapshot()).toMatchObject({ status: 'authenticated', session: AUTHENTICATED_SESSION });
      expect(failures).toHaveLength(1);
    });

    it('reads once for the two events of one return and again on the next return', async () => {
      const harness = createHarness();
      const { facade } = startFacade(harness, 'wiki-iframe', { adoptGrantedStorageAccessOnStart: false });
      await facade.loadSession();
      const reads = harness.requests('session').length;
      const read = harness.hold('session', { onAbort: 'reject' });
      // Returning to a tab fires visibilitychange and then focus.
      harness.emitVisible();
      harness.emitVisible();
      await settle();
      expect(harness.requests('session')).toHaveLength(reads + 1);
      expect(read.signal?.aborted).toBe(false);

      read.resolve(success(AUTHENTICATED_SESSION));
      await settle();
      harness.emitVisible();
      await settle();
      expect(harness.requests('session')).toHaveLength(reads + 2);
      expect(facade.getSnapshot()).toMatchObject({ status: 'authenticated', session: AUTHENTICATED_SESSION });
    });

    it('replaces a stalled refresh on a later return', async () => {
      const harness = createHarness();
      const { facade, failures } = startFacade(harness, 'wiki-iframe', { adoptGrantedStorageAccessOnStart: false });
      await facade.loadSession();
      const stalled = harness.hold('session', { onAbort: 'reject' });
      harness.emitVisible();
      await settle();

      await advance('30 minutes');
      harness.signIn(REPLACEMENT_SESSION);
      harness.emitVisible();
      await settle();

      expect(stalled.signal?.aborted).toBe(true);
      expect(failures).toEqual([]);
      expect(facade.getSnapshot()).toMatchObject({ status: 'authenticated', session: REPLACEMENT_SESSION });
    });

    it('cancels the refresh that a session change replaces without reporting it', async () => {
      const harness = createHarness();
      const { facade, failures } = startFacade(harness, 'wiki-iframe', { adoptGrantedStorageAccessOnStart: false });
      await facade.loadSession();
      const replaced = harness.hold('session', { onAbort: 'reject' });
      harness.emitVisible();
      harness.emitSessionBroadcast();
      await settle();

      expect(replaced.signal?.aborted).toBe(true);
      expect(failures).toEqual([]);
      expect(facade.getSnapshot()).toMatchObject({ status: 'authenticated', session: AUTHENTICATED_SESSION });
    });

    it.each(['workshop-top-level', 'workshop-tavern-iframe'] as const)(
      'leaves a %s startup without prior state unconfirmed until the page returns or a read is required',
      async (surface) => {
        const harness = createHarness();
        harness.respondOnce('session', async () => ({ kind: 'failure', failure: network }));
        const { facade, failures } = startFacade(harness, surface, { adoptGrantedStorageAccessOnStart: false });

        // A2: the Workshop startup effect's first read fails.
        await expect(facade.loadSession()).resolves.toMatchObject({ kind: 'failure', failure: network });
        expect(failures).toEqual([reported(network, 'unknown')]);
        // Unconfirmed, not signed out: the snapshot never claims `unauthenticated`.
        expect(facade.getSnapshot().status).toBe('error');
        expect(facade.getSnapshot().session).toBeUndefined();

        // Returning to the page reads the session again.
        harness.emitVisible();
        await settle();
        expect(harness.requests('session')).toHaveLength(2);
        expect(facade.getSnapshot()).toMatchObject({ status: 'authenticated', session: AUTHENTICATED_SESSION });
        expect(failures).toHaveLength(1);
      },
    );

    it('does not repeat a startup read whose failure is terminal when the page returns', async () => {
      const harness = createHarness();
      const terminal = {
        kind: 'terminal', stage: 'session-confirmation', reason: 'unsupported-schema',
        diagnostics: { error: new TypeError('newer schema'), status: 200 },
      } as const;
      harness.respondOnce('session', async () => ({ kind: 'failure', failure: terminal }));
      const { facade, failures } = startFacade(harness, 'workshop-top-level', { adoptGrantedStorageAccessOnStart: false });

      await facade.loadSession();
      harness.emitVisible();
      await settle();

      expect(harness.requests('session')).toHaveLength(1);
      expect(failures).toEqual([reported(terminal, 'unknown')]);
    });

    it('keeps the last confirmed anonymous state through repeated failures', async () => {
      const harness = createHarness();
      harness.signOut();
      const { facade, failures } = startFacade(harness, 'wiki-top-level', { adoptGrantedStorageAccessOnStart: false });
      await facade.loadSession();
      for (let read = 0; read < 2; read += 1) {
        harness.respondOnce('session', async () => ({ kind: 'failure', failure: network }));
        await facade.loadSession({ force: true });
      }

      expect(failures).toEqual([reported(network, 'anonymous'), reported(network, 'anonymous')]);
    });

    it.each([
      { surface: 'wiki-top-level', before: 'a failed read' },
      { surface: 'wiki-iframe', before: 'a signed-in embed' },
    ] as const)('lets a logout in flight on $before finish before a page return reads again', async ({ surface }) => {
      const harness = createHarness();
      harness.setDpopState(persistentDpopState());
      if (surface === 'wiki-top-level') harness.respondOnce('session', async () => ({ kind: 'failure', failure: network }));
      const { facade } = startFacade(harness, surface, { adoptGrantedStorageAccessOnStart: false });
      await facade.loadSession();
      await settle();
      expect(facade.getSnapshot().status).toBe(surface === 'wiki-top-level' ? 'error' : 'authenticated');
      const reads = harness.requests('session').length;
      const posted = harness.hold('logout');

      const logout = facade.logout();
      await settle();
      // The old Cookie is still valid while the logout POST is outstanding.
      harness.emitVisible();
      await settle();
      expect(harness.requests('session')).toHaveLength(reads);

      harness.signOut();
      posted.resolve(success(undefined));
      await expect(logout).resolves.toEqual({ kind: 'success' });
      // Only the logout's own confirmation read the server.
      expect(harness.requests('session')).toHaveLength(reads + 1);
      expect(facade.getSnapshot().status).toBe('unauthenticated');

      harness.emitVisible();
      await settle();
      expect(facade.getSnapshot().status).toBe('unauthenticated');
    });
  });

  it('cancels replaced ambient reads and fences late results after stop and restart', async () => {
    const harness = createHarness();
    const { facade } = startFacade(harness, 'wiki-iframe', { adoptGrantedStorageAccessOnStart: false });
    await facade.loadSession();
    const old = harness.hold('session');
    const current = harness.hold('session');
    harness.emitVisible();
    harness.emitSessionBroadcast();
    expect(old.signal?.aborted).toBe(true);
    expect(current.signal?.aborted).toBe(false);
    facade.stop();
    expect(current.signal?.aborted).toBe(true);
    facade.start();
    let notifications = 0;
    facade.subscribe(() => { notifications += 1; });
    const snapshot = facade.getSnapshot();
    old.resolve(success(REPLACEMENT_SESSION));
    current.resolve(success(REPLACEMENT_SESSION));
    await settle();
    expect(facade.getSnapshot()).toBe(snapshot);
    expect(notifications).toBe(0);
    harness.emitVisible();
    await settle();
    expect(harness.lastSignal('session')?.aborted).toBe(false);
  });

  it.each(['stop', 'surface'] as const)('ends a public session read on %s and permits a fresh read', async (ending) => {
    const harness = createHarness();
    const pending = harness.hold('session');
    const { facade } = startFacade(harness);
    const reading = facade.loadSession();
    if (ending === 'stop') { facade.stop(); facade.start(); }
    else facade.setSurface('workshop-top-level');
    expect(pending.signal?.aborted).toBe(true);
    pending.resolve(success(REPLACEMENT_SESSION));
    await expect(reading).resolves.toMatchObject({ kind: 'superseded' });
    expect(facade.getSnapshot().session).toBeUndefined();
    await expect(facade.loadSession()).resolves.toMatchObject({ kind: 'authenticated', session: AUTHENTICATED_SESSION });
  });

  it('ignores a Storage Access discovery from an earlier start', async () => {
    const harness = createHarness();
    const query = harness.hold('storage-access-query');
    const { facade } = startFacade(harness, 'wiki-iframe');
    facade.stop(); facade.start();
    query.resolve(true);
    await settle();
    expect(harness.requests('session')).toEqual([]);
    expect(harness.requests('embed-sync')).toEqual([]);
  });

  it('reports a rejected Storage Access discovery and keeps the session readable', async () => {
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    const harness = createHarness();
    const query = harness.hold('storage-access-query');
    const { facade } = startFacade(harness, 'wiki-iframe');
    const defect = new TypeError('hasStorageAccess is not a function');
    query.reject(defect);
    await settle();

    expect(reportError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      message: 'Browser Auth Storage Access discovery failed',
      cause: defect,
    }));
    expect(harness.requests('embed-sync')).toEqual([]);
    await expect(facade.loadSession()).resolves.toMatchObject({
      kind: 'authenticated', session: AUTHENTICATED_SESSION,
    });
  });

  it('cancels a session confirmation and ignores its late response', async () => {
    const harness = createHarness();
    harness.signOut();
    const { facade, results } = startFacade(harness, 'wiki-iframe', { adoptGrantedStorageAccessOnStart: false });
    facade.startLogin('prompt', { returnTo: '/embed/applause' }); await settle();
    const pending = harness.hold('session');
    facade.continueLogin();
    await advance(500);
    expect(facade.getSnapshot().status).toBe('loading');
    facade.cancelLogin();
    expect(pending.signal?.aborted).toBe(true);
    expect(facade.getSnapshot().status).not.toBe('loading');
    const snapshot = facade.getSnapshot();
    pending.resolve(success(AUTHENTICATED_SESSION)); await settle();
    expect(facade.getSnapshot()).toBe(snapshot);
    expect(results).toEqual([]);
  });

  it('keeps the newer session when an older request generation arrives late', async () => {
    const harness = createHarness();
    const old = harness.hold('session');
    const { facade } = startFacade(harness);

    const oldRequest = facade.loadSession();
    harness.signIn(REPLACEMENT_SESSION);
    const newRequest = facade.loadSession({ force: true });
    await expect(newRequest).resolves.toMatchObject({
      kind: 'authenticated',
      session: { sessionKey: REPLACEMENT_SESSION.sessionKey },
    });
    old.resolve(success(AUTHENTICATED_SESSION));
    await expect(oldRequest).resolves.toMatchObject({
      kind: 'authenticated',
      session: { sessionKey: REPLACEMENT_SESSION.sessionKey },
    });
    expect(facade.getSnapshot().session?.sessionKey)
      .toBe(REPLACEMENT_SESSION.sessionKey);
  });

  it('restores a validated redirect result without an eager anonymous session read', async () => {
    const harness = createHarness();
    harness.setStoredResult({
      type: AUTH_REDIRECT_RESULT_TYPE,
      ok: true,
      surface: 'settings',
    });
    const { results } = startFacade(harness);
    expect(harness.requests('session')).toEqual([]);

    await advance(0);
    await settle();

    expect(harness.requests('session')).toHaveLength(1);
    expect(results[0]).toMatchObject({
      kind: 'authenticated',
      intent: 'settings',
    });
  });

  it('bounds a stalled restored redirect confirmation and ignores its late result', async () => {
    const harness = createHarness();
    harness.setStoredResult({
      type: AUTH_REDIRECT_RESULT_TYPE,
      ok: true,
      surface: 'settings',
    });
    const read = harness.hold('session');
    const { facade, results } = startFacade(harness);
    await advance(0);
    await settle();
    expect(facade.getSnapshot().flow.phase).toBe('verifying-session');

    await advance(10_000);
    expect(results).toMatchObject([{
      kind: 'failure',
      failure: { kind: 'retryable', stage: 'session-confirmation', reason: 'deadline-exceeded' },
    }]);
    expect(read.signal?.aborted).toBe(true);
    expect(facade.getSnapshot().flow.phase).toBe('failed');

    read.resolve(success(AUTHENTICATED_SESSION));
    await settle();
    expect(results).toHaveLength(1);
    expect(facade.getSnapshot().flow.phase).toBe('failed');
    expect(facade.getSnapshot().session).toBeUndefined();
  });

  it('keeps a newer session refresh alive when restored confirmation times out', async () => {
    const harness = createHarness();
    harness.setStoredResult({
      type: AUTH_REDIRECT_RESULT_TYPE,
      ok: true,
      surface: 'settings',
    });
    const confirmation = harness.hold('session');
    const refresh = harness.hold('session');
    const { facade, results } = startFacade(harness);
    await advance(0);
    harness.emitSessionBroadcast();
    await settle();

    await advance(10_000);
    expect(results[0]).toMatchObject({ kind: 'failure', failure: { reason: 'deadline-exceeded' } });
    expect(facade.getSnapshot().status).toBe('loading');
    confirmation.resolve(success(AUTHENTICATED_SESSION));
    await settle();
    expect(facade.getSnapshot().status).toBe('loading');
    expect(facade.getSnapshot().session).toBeUndefined();

    refresh.resolve(success(REPLACEMENT_SESSION));
    await settle();
    expect(facade.getSnapshot()).toMatchObject({
      status: 'authenticated', session: { sessionKey: REPLACEMENT_SESSION.sessionKey },
    });
  });

  it.each(['read', 'clear'] as const)(
    'ends loading without committing when restored confirmation times out during DPoP %s', async (stage) => {
      const harness = createHarness();
      harness.setStoredResult({ type: AUTH_REDIRECT_RESULT_TYPE, ok: true, surface: 'settings' });
      if (stage === 'clear') harness.setDpopState(persistentDpopState());
      const read = stage === 'read' ? harness.hold('dpop-read') : undefined;
      const clear = stage === 'clear' ? harness.hold('dpop-clear') : undefined;
      const { facade, results } = startFacade(harness);
      await advance(0);
      await settle();
      expect(facade.getSnapshot().status).toBe('loading');
      await advance(10_000);
      expect(results[0]).toMatchObject({ kind: 'failure', failure: { reason: 'deadline-exceeded' } });
      expect(facade.getSnapshot().status).toBe('error');
      read?.resolve({ kind: 'success', state: harness.getDpopState() });
      clear?.resolve({ kind: 'superseded', state: harness.getDpopState() });
      await settle();
      expect(facade.getSnapshot().status).toBe('error');
      expect(facade.getSnapshot().session).toBeUndefined();
    },
  );

  it.each(['read', 'clear'] as const)(
    'keeps a completed same-generation session read when an older DPoP %s is aborted', async (stage) => {
      const harness = createHarness();
      const original = persistentDpopState();
      harness.setDpopState(original);
      harness.signOut();
      const { facade } = startFacade(harness, 'wiki-iframe');
      await facade.loadSession();
      await settle();

      harness.respondOnce('dpop-read', async () => ({ kind: 'success', state: { ...original, credential: null } }));
      const read = stage === 'read' ? harness.hold('dpop-read') : undefined;
      const clear = stage === 'clear' ? harness.hold('dpop-clear') : undefined;
      // The consumer read sees a Cookie session that is gone by the next read.
      harness.respondOnce('session', async () => success(AUTHENTICATED_SESSION));
      const requirement = facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
      await settle();
      await expect(facade.loadSession()).resolves.toMatchObject({ kind: 'unauthenticated' });
      await advance(10_000);
      await expect(requirement).resolves.toMatchObject({ kind: 'failure', failure: { reason: 'deadline-exceeded' } });
      read?.resolve({ kind: 'success', state: original });
      clear?.resolve({ kind: 'superseded', state: original });
      await settle();
      expect(facade.getSnapshot().status).toBe('unauthenticated');
      expect(facade.getSnapshot().session).toBeUndefined();
      // An aborted read must not go on to clear a credential it found afterwards.
      expect(harness.requests('dpop-clear')).toHaveLength(stage === 'clear' ? 1 : 0);
    },
  );

  it('does not overwrite a completed newer read when an older HTTP read rejects on abort', async () => {
    const harness = createHarness();
    harness.signOut();
    const { facade } = startFacade(harness, 'wiki-iframe');
    await facade.loadSession();
    harness.hold('session', { onAbort: 'reject' });
    harness.fail('session', { kind: 'retryable', stage: 'session-confirmation', reason: 'server-unavailable' });
    const requirement = facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
    await settle();
    await expect(facade.loadSession()).resolves.toMatchObject({ kind: 'failure' });
    expect(facade.getSnapshot().status).toBe('error');

    await advance(10_000);
    await expect(requirement).resolves.toMatchObject({ kind: 'failure', failure: { reason: 'deadline-exceeded' } });
    await settle();
    expect(facade.getSnapshot().status).toBe('error');
  });

  it.each(['rejects', 'reports a failure'] as const)(
    'leaves a pending same-generation read loading when an aborted older read %s', async (settlement) => {
      const harness = createHarness();
      harness.signOut();
      const { facade } = startFacade(harness, 'wiki-iframe');
      await facade.loadSession();
      harness.hold('session', { onAbort: settlement === 'rejects' ? 'reject' : {
        kind: 'failure',
        failure: { kind: 'retryable', stage: 'session-confirmation', reason: 'server-unavailable' },
      } });
      const next = harness.hold('session');
      const requirement = facade.requireConsumer(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
      await settle();
      const replacement = facade.loadSession();
      await advance(10_000);
      await expect(requirement).resolves.toMatchObject({ kind: 'failure', failure: { reason: 'deadline-exceeded' } });
      await settle();
      expect(facade.getSnapshot().status).toBe('loading');
      next.resolve(success(UNAUTHENTICATED_SESSION));
      await expect(replacement).resolves.toMatchObject({ kind: 'unauthenticated' });
      expect(facade.getSnapshot().status).toBe('unauthenticated');
    },
  );

  it('syncs a completed DPoP clear after retry without committing the old session', async () => {
    const harness = createHarness();
    harness.setStoredResult({ type: AUTH_REDIRECT_RESULT_TYPE, ok: true, surface: 'settings' });
    const original = persistentDpopState();
    const cleared = { ...original, generation: '00000000-0000-4000-8000-000000000003', credential: null };
    harness.setDpopState(original);
    const clear = harness.hold('dpop-clear');
    const { facade } = startFacade(harness);
    await advance(0);
    await settle();
    await advance(10_000);
    facade.startLogin('settings');
    expect(harness.navigationsOf('login-form')).toHaveLength(1);

    harness.setDpopState(cleared);
    clear.resolve({ kind: 'committed', state: cleared });
    await settle();
    expect(facade.getSnapshot().session).toBeUndefined();
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
    expect(harness.broadcasts).toBe(1);
  });

  it('syncs and announces a DPoP clear that commits after its session read was replaced', async () => {
    const harness = createHarness();
    const original = persistentDpopState();
    const cleared = { ...original, generation: '00000000-0000-4000-8000-000000000003', credential: null };
    harness.setDpopState(original);
    const clear = harness.hold('dpop-clear');
    const { facade } = startFacade(harness);
    await settle();
    const replaced = facade.loadSession();
    await settle();
    expect(harness.requests('dpop-clear')).toHaveLength(1);

    facade.expireSession();
    await settle();
    harness.setDpopState(cleared);
    clear.resolve({ kind: 'committed', state: cleared });

    await expect(replaced).resolves.toMatchObject({ kind: 'superseded' });
    expect(facade.getSnapshot().status).toBe('unauthenticated');
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
    expect(harness.broadcasts).toBe(1);
  });

  it.each(['committed', 'failure'] as const)(
    'keeps a newer DPoP credential when an older clear settles as %s', async (settlement) => {
      const harness = createHarness();
      const original = persistentDpopState();
      const newer = persistentDpopState('00000000-0000-4000-8000-000000000004');
      harness.setDpopState(original);
      const clear = harness.hold('dpop-clear');
      const { facade } = startFacade(harness);
      await settle();
      const replaced = facade.loadSession();
      await settle();

      harness.setDpopState(newer);
      harness.signOut();
      harness.emitSessionBroadcast();
      await settle();
      clear.resolve(settlement === 'failure'
        ? { kind: 'failure', reason: 'storage-unavailable' }
        : { kind: 'committed', state: { ...original, generation: '00000000-0000-4000-8000-000000000003', credential: null } });

      await expect(replaced).resolves.toMatchObject({ kind: 'superseded' });
      expect(facade.getSnapshot().consumerAuthorizations).toMatchObject([
        { authorizationId: newer.generation },
      ]);
    },
  );

  it('does not restore a credential from a read that started before its clear committed', async () => {
    const harness = createHarness();
    const original = persistentDpopState();
    const cleared = { ...original, generation: '00000000-0000-4000-8000-000000000003', credential: null };
    harness.setDpopState(original);
    const clear = harness.hold('dpop-clear');
    const { facade } = startFacade(harness);
    await settle();
    const session = facade.loadSession();
    await settle();

    const staleRead = harness.hold('dpop-read');
    harness.emitVisible();
    harness.setDpopState(cleared);
    clear.resolve({ kind: 'committed', state: cleared });
    await session;
    staleRead.resolve({ kind: 'success', state: original });
    await settle();

    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
  });

  it('confirms a restored redirect that completes within its bound', async () => {
    const harness = createHarness();
    harness.setStoredResult({
      type: AUTH_REDIRECT_RESULT_TYPE,
      ok: true,
      surface: 'settings',
    });
    const read = harness.hold('session');
    const { results } = startFacade(harness);
    await advance(9_000);
    read.resolve(success(AUTHENTICATED_SESSION));
    await settle();
    await advance(10_000);
    expect(results).toMatchObject([{ kind: 'authenticated', intent: 'settings' }]);
  });

  it('reloads a cached session that has passed its expiry before requiring it', async () => {
    const harness = createHarness();
    harness.signIn({
      ...AUTHENTICATED_SESSION,
      expiresAt: new Date(fixtureNow() + 60_000).toISOString(),
    });
    const { facade } = startFacade(harness);
    await expect(facade.requireSession()).resolves.toMatchObject({ kind: 'authenticated' });
    // The server forgets the session; only a fresh read would notice.
    harness.signOut();
    await expect(facade.requireSession()).resolves.toMatchObject({ kind: 'authenticated' });

    await advance(61_000);
    await expect(facade.requireSession()).resolves.toMatchObject({ kind: 'unauthenticated' });
    expect(facade.getSnapshot().session).toBeUndefined();
  });

  it('commits persistent logout before the Cookie request and broadcasts again once confirmed', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    harness.signOut();
    const { facade } = startFacade(harness, 'wiki-iframe');
    await settle();
    const posted = harness.hold('logout');

    const logout = facade.logout();
    await settle();
    expect(harness.getDpopState().credential).toBeNull();
    expect(harness.broadcasts).toBe(1);
    posted.resolve(success(undefined));
    await expect(logout).resolves.toEqual({ kind: 'success' });

    expect(harness.requests('dpop-clear')).toHaveLength(1);
    expect(harness.requests('logout')).toHaveLength(1);
    expect(harness.broadcasts).toBe(2);
    expect(harness.getDpopState().credential).toBeNull();
    expect(facade.getSnapshot().consumerAuthorizations).toEqual([]);
  });

  it.each([
    { outcome: 'succeeds', post: success(undefined) },
    { outcome: 'fails', post: { kind: 'failure', failure: { kind: 'retryable', stage: 'session-confirmation', reason: 'network' } } },
  ] as const)('converges another tab that handled the DPoP broadcast early when logout $outcome', async ({ outcome, post }) => {
    const sender = createHarness();
    const receiver = createHarness({ sharing: sender });
    const { facade: senderTab } = startFacade(sender);
    const { facade: receiverTab } = startFacade(receiver);
    await senderTab.loadSession();
    await receiverTab.loadSession();
    const posted = sender.hold('logout');

    const logout = senderTab.logout();
    await settle();
    // The receiver rereads the still-valid Cookie before the logout POST completes.
    expect(sender.broadcasts).toBe(1);
    expect(receiver.requests('session')).toHaveLength(2);
    expect(receiverTab.getSnapshot().status).toBe('authenticated');

    if (outcome === 'succeeds') sender.signOut();
    posted.resolve(post);
    await expect(logout).resolves.toMatchObject({ kind: outcome === 'succeeds' ? 'success' : 'failure' });
    await settle();

    const status = outcome === 'succeeds' ? 'unauthenticated' : 'authenticated';
    expect(receiverTab.getSnapshot().status).toBe(status);
    await expect(receiverTab.loadSession()).resolves.toMatchObject({ kind: status });
  });

  it('confirms Cookie deletion with a fresh read before reporting logout success', async () => {
    const harness = createHarness();
    const { facade } = startFacade(harness);
    await facade.loadSession();
    const confirmation = harness.hold('session');
    const logout = facade.logout();
    await settle();
    expect(facade.getSnapshot().status).toBe('authenticated');
    confirmation.resolve(success(UNAUTHENTICATED_SESSION));
    await expect(logout).resolves.toEqual({ kind: 'success' });
    expect(facade.getSnapshot().status).toBe('unauthenticated');
  });

  it('discards an ordinary session read started while logout was pending', async () => {
    const harness = createHarness();
    const { facade } = startFacade(harness);
    const posted = harness.hold('logout');
    const logout = facade.logout();
    await settle();
    const oldSession = harness.hold('session');
    const ordinaryRead = facade.loadSession();
    harness.signOut();
    posted.resolve(success(undefined));
    await expect(logout).resolves.toEqual({ kind: 'success' });
    oldSession.resolve(success(AUTHENTICATED_SESSION));
    await ordinaryRead;
    expect(facade.getSnapshot().status).toBe('unauthenticated');
  });

  it('discards session adoption waiting for persistent credential cleanup after logout', async () => {
    const harness = createHarness();
    harness.setDpopState(persistentDpopState());
    const { facade } = startFacade(harness);
    await settle();
    const cleanup = harness.hold('dpop-clear');
    const oldSession = facade.loadSession();
    await settle();
    harness.signOut();
    await expect(facade.logout()).resolves.toEqual({ kind: 'success' });
    cleanup.resolve({ kind: 'committed', state: harness.getDpopState() });
    await expect(oldSession).resolves.toMatchObject({ kind: 'superseded' });
    expect(facade.getSnapshot().status).toBe('unauthenticated');
  });

  it('retains the server-confirmed session when the browser rejects Cookie deletion', async () => {
    const harness = createHarness();
    const { facade } = startFacade(harness);
    await facade.loadSession();
    harness.rejectCookieDeletion();
    harness.signIn(REPLACEMENT_SESSION);
    await expect(facade.logout()).resolves.toMatchObject({ kind: 'failure' });
    expect(facade.getSnapshot()).toMatchObject({ status: 'authenticated', session: REPLACEMENT_SESSION });
  });

  it('does not report logout success when its confirmation cannot reach the server', async () => {
    const harness = createHarness();
    const { facade } = startFacade(harness);
    await facade.loadSession();
    const failure = { kind: 'retryable', stage: 'session-confirmation', reason: 'network' } as const;
    harness.fail('session', failure);
    await expect(facade.logout()).resolves.toMatchObject({ kind: 'failure', failure });
    expect(facade.getSnapshot().status).toBe('authenticated');
  });

  it.each(['login', 'logout', 'stop'] as const)(
    'ignores an old logout confirmation after a newer %s', async (replacement) => {
      const harness = createHarness();
      const { facade } = startFacade(harness);
      await facade.loadSession();
      const confirmation = harness.hold('session');
      const oldLogout = facade.logout();
      await settle();
      if (replacement === 'login') facade.startLogin('settings');
      if (replacement === 'stop') facade.stop();
      if (replacement === 'logout') {
        harness.rejectCookieDeletion();
        harness.signIn();
        await expect(facade.logout()).resolves.toMatchObject({ kind: 'failure' });
      }
      confirmation.resolve(success(UNAUTHENTICATED_SESSION));
      await expect(oldLogout).resolves.toMatchObject({
        kind: 'failure', failure: { reason: 'session-superseded' },
      });
      expect(facade.getSnapshot().status).toBe('authenticated');
    },
  );

  it('does not restore persisted DPoP authorization from a read discarded by logout', async () => {
    const harness = createHarness();
    harness.signOut();
    const { facade } = startFacade(harness);
    await settle();
    const previousCredential = persistentDpopState();
    const pendingRead = harness.hold('dpop-read');
    harness.signIn();
    const loading = facade.loadSession({ force: true });
    await settle();

    // PR4 confirms logout with a fresh authoritative Cookie session read.
    await expect(facade.logout()).resolves.toEqual({ kind: 'success' });
    expect(facade.getSnapshot().status).toBe('unauthenticated');
    pendingRead.resolve({ kind: 'success', state: previousCredential });

    await expect(loading).resolves.toEqual({ kind: 'superseded' });
    expect(facade.getSnapshot()).toMatchObject({
      status: 'unauthenticated',
      consumerAuthorizations: [],
    });
    expect(facade.getSnapshot().session).toBeUndefined();
  });

  it('preserves Cookie-only logout when persistent DPoP storage is unsupported', async () => {
    const harness = createHarness();
    harness.setDpopStorageSupported(false);
    harness.signOut();
    const { facade } = startFacade(harness);

    await expect(facade.logout()).resolves.toEqual({ kind: 'success' });

    expect(harness.requests('dpop-clear')).toEqual([]);
    expect(harness.requests('logout')).toHaveLength(1);
    expect(harness.broadcasts).toBe(1);
  });
});
