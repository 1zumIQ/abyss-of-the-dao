/** @vitest-environment jsdom */

import { createBrowserAuthFacade, type BrowserAuthFacade, type BrowserAuthSnapshot } from '@daoyuan/auth/browser';
import { encodeAuthSessionResponse, type AuthSessionResponse } from '@daoyuan/auth/contracts';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';

import { DataFailure } from './DataFailure';
import { messages } from './messages';
import { WorkshopBrowserAuthProvider } from './useWorkshopBrowserAuth';

vi.mock('next/navigation', () => ({
  notFound: () => { throw new Error('notFound'); },
  useRouter: () => ({ refresh: () => undefined }),
}));

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);

const FAILURE_ID = 'adaba7e9-acea-430e-a6f3-f56364f52f0d';

type Session = NonNullable<BrowserAuthSnapshot['session']>;

/**
 * An auth facade holding a session snapshot; `loadSession` is the forced
 * reconciliation read the failure state may issue.
 */
function createAuthFacade(initial: Pick<BrowserAuthSnapshot, 'status' | 'sessionRevision'> & { sessionKey?: string }) {
  const listeners = new Set<() => void>();
  const snapshotOf = ({ sessionKey, ...state }: typeof initial): BrowserAuthSnapshot => ({
    ...state,
    consumerAuthorizations: [],
    flow: { generation: 0, phase: 'idle' },
    ...(sessionKey ? { session: { sessionKey } as Session } : {}),
  });
  let snapshot = snapshotOf(initial);
  const loadSession = vi.fn(async (_options?: { force?: boolean }) => (
    snapshot.session
      ? { kind: 'authenticated', session: snapshot.session }
      : { kind: 'unauthenticated', reason: 'missing' }
  ));
  const facade = {
    start: () => undefined,
    stop: () => undefined,
    setSurface: () => undefined,
    loadSession,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    subscribeLoginResults: () => () => undefined,
    subscribeSessionChanges: () => () => undefined,
    getSnapshot: () => snapshot,
    cancelLogin: () => undefined,
  } as unknown as BrowserAuthFacade;
  return {
    facade,
    /** Forced reconciliation reads, excluding the provider's own start-up load. */
    forcedLoads: () => loadSession.mock.calls.filter(([options]) => options?.force === true),
    publish(next: typeof initial) {
      snapshot = snapshotOf(next);
      act(() => { for (const listener of listeners) listener(); });
    },
  };
}

/** A signed-in session as the session endpoint answers it. */
function signedIn(sessionKey: string): AuthSessionResponse {
  return {
    authenticated: true,
    profile: { username: 'dao_user', displayName: '道友', avatarUrl: null },
    sessionKey,
    expiresAt: new Date(Date.now() + 60 * 60_000).toISOString(),
  };
}

/**
 * The session endpoint behind the Workshop's real auth facade. The start-up read answers at once
 * with `initial`; every later read is held until the test answers it.
 */
function serveSessions(initial: AuthSessionResponse) {
  const held: ((session: AuthSessionResponse) => void)[] = [];
  let reads = 0;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const { pathname } = new URL(String(input), window.location.origin);
    if (pathname !== '/api/auth/session') throw new TypeError(`Unexpected request to ${pathname}`);
    reads += 1;
    const session = reads === 1
      ? initial
      : await new Promise<AuthSessionResponse>((resolve) => { held.push(resolve); });
    return Response.json(encodeAuthSessionResponse(session));
  });
  return {
    /** Session reads made so far, the start-up read included. */
    reads: () => reads,
    /** Answers the oldest held read. */
    answer(session: AuthSessionResponse) {
      const resolve = held.shift();
      if (!resolve) throw new Error('No session read is waiting');
      resolve(session);
    },
  };
}

type FailureProps = Partial<ComponentProps<typeof DataFailure>> & Pick<ComponentProps<typeof DataFailure>, 'error'>;

function renderFailure(
  props: FailureProps,
  auth = createAuthFacade({ status: 'authenticated', sessionRevision: 1, sessionKey: 'session-a' }),
) {
  const failure = (next: FailureProps) => (
    <WorkshopBrowserAuthProvider createFacade={() => auth.facade}>
      <DataFailure
        forbiddenDescription="This account cannot review content."
        forbiddenTitle="This account does not have review permissions"
        onRetry={vi.fn()}
        returnTo="/workshop/review"
        scopeLabel="Review desk"
        {...next}
      />
    </WorkshopBrowserAuthProvider>
  );
  const view = render(failure(props));
  return { auth, rerender: (next: FailureProps) => view.rerender(failure(next)) };
}

describe('DataFailure', () => {
  describe('401 with an authenticated browser session', () => {
    function stillUnauthorized() {
      return vi.fn(async () => {
        throw new WorkshopDataError('http-status', 'still unauthorized', 401);
      });
    }

    it('checks the sign-in state first', async () => {
      renderFailure({ error: new WorkshopDataError('http-status', 'unauthorized', 401), onRetry: stillUnauthorized() });

      expect(screen.getByRole('heading', { name: t('workshopauthenticationfailure.checkingSignInState') }))
        .toBeInTheDocument();
      await screen.findByRole('heading', { name: t('workshopauthenticationfailure.signInStateIsOutOfSync') });
    });

    it('reports an out-of-sync sign-in after a forced session read and one retry', async () => {
      const retry = stillUnauthorized();
      const { auth } = renderFailure({ error: new WorkshopDataError('http-status', 'unauthorized', 401), onRetry: retry });

      expect(await screen.findByRole('heading', { name: t('workshopauthenticationfailure.signInStateIsOutOfSync') }))
        .toBeInTheDocument();
      expect(auth.forcedLoads()).toHaveLength(1);
      expect(retry).toHaveBeenCalledOnce();
    });

    it('offers signing in again rather than a first sign-in', async () => {
      renderFailure({ error: new WorkshopDataError('http-status', 'unauthorized', 401), onRetry: stillUnauthorized() });
      await screen.findByRole('heading', { name: t('workshopauthenticationfailure.signInStateIsOutOfSync') });

      expect(screen.getByRole('button', { name: t('workshopauthenticationfailure.signInAgain') })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: t('workshoploginaction.signInWithDiscord') }))
        .not.toBeInTheDocument();
    });

    describe('with the Workshop auth facade', () => {
      afterEach(() => vi.unstubAllGlobals());

      /** Shows the 401 under the real facade once it holds its forced session read. */
      async function checkWithHeldSession() {
        const sessions = serveSessions(signedIn('session_a_0123456789'));
        const retry = stillUnauthorized();
        const facade = createBrowserAuthFacade({ surface: 'workshop-top-level' });
        const loads = vi.spyOn(facade, 'loadSession');
        const page = (failed: boolean) => (
          <WorkshopBrowserAuthProvider createFacade={() => facade}>
            {failed ? <DataFailure
              error={new WorkshopDataError('http-status', 'unauthorized', 401)}
              forbiddenDescription="This account cannot review content."
              forbiddenTitle="This account does not have review permissions"
              onRetry={retry}
              returnTo="/workshop/review"
              scopeLabel="Review desk"
            /> : <p>Review queue</p>}
          </WorkshopBrowserAuthProvider>
        );
        const view = render(page(true));
        await waitFor(() => expect(sessions.reads()).toBe(2));
        return {
          retry,
          sessions,
          closeFailure: () => view.rerender(page(false)),
          /** Settles once the facade has answered the forced read and the failure state has seen it. */
          forcedLoadSettled: () => act(async () => { await loads.mock.results.at(-1)?.value; }),
        };
      }

      it('retries the private read once after the session check reports loading', async () => {
        const { retry, sessions } = await checkWithHeldSession();

        sessions.answer(signedIn('session_a_0123456789'));

        expect(await screen.findByRole('heading', { name: t('workshopauthenticationfailure.signInStateIsOutOfSync') }))
          .toBeInTheDocument();
        expect(retry).toHaveBeenCalledOnce();
      });

      it('drops a held check once the failure state closes', async () => {
        const { retry, sessions, closeFailure, forcedLoadSettled } = await checkWithHeldSession();

        closeFailure();
        sessions.answer(signedIn('session_a_0123456789'));

        await forcedLoadSettled();
        expect(retry).not.toHaveBeenCalled();
      });

      it('checks a replacing account again instead of retrying for the first', async () => {
        const { retry, sessions } = await checkWithHeldSession();

        sessions.answer(signedIn('session_b_0123456789'));

        await waitFor(() => expect(sessions.reads()).toBe(3));
        expect(retry).not.toHaveBeenCalled();
        expect(screen.getByRole('heading', { name: t('workshopauthenticationfailure.checkingSignInState') }))
          .toBeInTheDocument();
      });
    });

    it('reconciles only once across later 401s and session refreshes', async () => {
      const retry = stillUnauthorized();
      const { auth, rerender } = renderFailure({ error: new WorkshopDataError('http-status', 'unauthorized', 401), onRetry: retry });
      await screen.findByRole('heading', { name: t('workshopauthenticationfailure.signInStateIsOutOfSync') });

      rerender({ error: new WorkshopDataError('http-status', 'unauthorized again', 401), onRetry: retry });
      auth.publish({ status: 'authenticated', sessionRevision: 2, sessionKey: 'session-a' });
      rerender({ error: new WorkshopDataError('http-status', 'unauthorized after refresh', 401), onRetry: retry });

      await waitFor(() => expect(auth.forcedLoads()).toHaveLength(1));
      expect(retry).toHaveBeenCalledOnce();
    });
  });

  it('offers sign-in, without the page context, when the browser session is absent', () => {
    const { auth } = renderFailure(
      {
        contextDescription: 'Include this page link in your report.',
        error: new WorkshopDataError('http-status', 'unauthorized', 401),
        fallbackTitle: 'Review data is temporarily unavailable',
      },
      createAuthFacade({ status: 'unauthenticated', sessionRevision: 2 }),
    );

    expect(screen.getByRole('heading', { name: t('failurestate.signInToManageTheWorkshop') })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(t('failurestate.needsADiscordSignIn', { scope: 'Review desk' }));
    expect(screen.getByRole('button', { name: t('workshoploginaction.signInWithDiscord') })).toBeInTheDocument();
    expect(screen.getByRole('alert')).not.toHaveTextContent('Include this page link');
    expect(auth.forcedLoads()).toHaveLength(0);
  });

  describe('forbidden access', () => {
    function renderForbidden() {
      renderFailure({
        contextDescription: 'Include this page link in your report.',
        error: new WorkshopDataError('http-status', 'private permission detail', 403, 'FORBIDDEN', null, FAILURE_ID),
        fallbackTitle: 'Review data is temporarily unavailable',
      });
    }

    it('explains the refusal with the page’s own copy and no sign-in', () => {
      renderForbidden();

      expect(screen.getByRole('heading', { name: 'This account does not have review permissions' })).toBeInTheDocument();
      expect(screen.getByText('This account cannot review content.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: t('workshoploginaction.signInWithDiscord') }))
        .not.toBeInTheDocument();
    });

    it('carries no context, diagnostics line or server detail', () => {
      renderForbidden();

      const alert = screen.getByRole('alert');
      expect(alert).not.toHaveTextContent('Include this page link');
      expect(alert).not.toHaveTextContent(t('failuredetails.line'));
      expect(alert).not.toHaveTextContent('private permission detail');
    });
  });

  describe('failed read', () => {
    function renderUnavailable() {
      renderFailure({
        error: new WorkshopDataError('http-status', 'private detail', 503, 'SERVICE_UNAVAILABLE', null, FAILURE_ID),
        pageLabel: 'Works',
        returnTo: '/workshop/admin/packages',
        scopeLabel: 'Administration',
      });
    }

    it('titles the failure after the page and offers a retry', () => {
      renderUnavailable();

      expect(screen.getByRole('heading', { name: t('failurestate.couldNotLoad', { page: 'Works' }) })).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(t('failurestate.theServerDidNotAnswer'));
      expect(screen.getByRole('button', { name: t('failurestate.tryAgain') })).toBeEnabled();
      expect(screen.getByRole('alert')).not.toHaveTextContent('private detail');
    });

    it('reveals the failure ID behind a quiet diagnostics line', () => {
      renderUnavailable();

      fireEvent.click(screen.getByText(t('failuredetails.line')));

      expect(screen.getByText(new RegExp(FAILURE_ID, 'u'))).toBeVisible();
    });
  });

  it('shows the facts of another client’s failure that the page supplies', () => {
    renderFailure({ error: new Error('stand-in'), details: { failureId: FAILURE_ID, code: 'NOTIFICATIONS_UNAVAILABLE' } });

    expect(screen.getByText(new RegExp(FAILURE_ID, 'u'))).toHaveTextContent('NOTIFICATIONS_UNAVAILABLE');
  });

  it.each([
    ['a page older than the server', new WorkshopDataError('response-incompatible', 'incompatible', 200), true],
    ['an unavailable server', new WorkshopDataError('http-status', 'unavailable', 503), false],
  ])('offers a page reload only to %s', (_failure, error, reload) => {
    renderFailure({ error });

    expect(screen.queryAllByRole('button', { name: t('failurestate.reloadPage') })).toHaveLength(reload ? 1 : 0);
  });

  it('adds the page context to a recoverable failure and retries through the shared action', () => {
    const retry = vi.fn();
    renderFailure({
      contextDescription: 'Include this page link in your report.',
      error: new WorkshopDataError('request-failed', 'offline'),
      fallbackTitle: 'Review data is temporarily unavailable',
      onRetry: retry,
    });

    expect(screen.getByRole('heading', { name: t('failurestate.couldNotLoad', { page: 'Review desk' }) }))
      .toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(t('failurestate.theServerDidNotAnswer'));
    expect(screen.getByRole('alert')).toHaveTextContent('Include this page link in your report.');
    fireEvent.click(screen.getByRole('button', { name: t('failurestate.tryAgain') }));

    expect(retry).toHaveBeenCalledOnce();
  });

  it('keeps a missing record in place when the page gives its missing state', () => {
    renderFailure({
      error: new WorkshopDataError('http-status', 'missing', 404),
      missing: {
        title: 'This work isn’t here',
        description: 'It may have been deleted, or the link is wrong.',
        action: <a href="/workshop/admin/packages">Back to Works</a>,
      },
      notFoundWhenMissing: true,
      returnTo: '/workshop/admin/packages/1',
      scopeLabel: 'Administration',
    });

    expect(screen.getByRole('heading', { name: 'This work isn’t here' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Works' })).toHaveAttribute('href', '/workshop/admin/packages');
    expect(screen.queryByRole('button', { name: t('failurestate.tryAgain') })).not.toBeInTheDocument();
  });
});
