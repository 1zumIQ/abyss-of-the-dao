/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';

import { DataFailure } from './DataFailure';

const auth = vi.hoisted(() => ({
  facade: {} as { loadSession: ReturnType<typeof vi.fn> },
  loadSession: vi.fn(),
  snapshot: {
    status: 'authenticated',
    sessionRevision: 1,
    session: { sessionKey: 'session-a' },
  } as {
    status: 'authenticated' | 'unauthenticated';
    sessionRevision: number;
    session?: { sessionKey: string };
  },
}));

vi.mock('./useWorkshopBrowserAuth', () => ({
  useWorkshopBrowserAuth: () => ({
    facade: auth.facade,
    snapshot: auth.snapshot,
  }),
}));

vi.mock('./LoginAction', () => ({
  LoginAction: ({ children = 'Sign in with Discord', secondaryAction }: { children?: string; secondaryAction?: ReactNode }) => (
    <>{secondaryAction}<button type="button">{children}</button></>
  ),
}));

beforeEach(() => {
  auth.loadSession.mockReset();
  auth.facade.loadSession = auth.loadSession;
  auth.snapshot = {
    status: 'authenticated',
    sessionRevision: 1,
    session: { sessionKey: 'session-a' },
  };
});

describe('DataFailure', () => {
  it('reconciles an authenticated 401 once and never falls back to a login claim', async () => {
    auth.loadSession.mockResolvedValue({
      kind: 'authenticated',
      session: { sessionKey: 'session-a' },
    });
    const retry = vi.fn(async () => {
      throw new WorkshopDataError('http', 'still unauthorized', 401);
    });
    const view = render(
      <DataFailure
        error={new WorkshopDataError('http', 'unauthorized', 401)}
        forbiddenDescription="This account cannot review content."
        forbiddenTitle="This account does not have review permissions"
        onRetry={retry}
        returnTo="/workshop/review"
        scopeLabel="Review desk"
      />,
    );

    expect(screen.getByRole('heading', { name: "Checking sign-in state" }))
      .toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /Sign-in needs to be refreshed/ }))
      .toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Sign in with Discord" }))
      .not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Sign in again" })).toBeInTheDocument();
    expect(auth.loadSession).toHaveBeenCalledOnce();
    expect(auth.loadSession).toHaveBeenCalledWith({ force: true });
    expect(retry).toHaveBeenCalledOnce();

    view.rerender(
      <DataFailure
        error={new WorkshopDataError('http', 'unauthorized again', 401)}
        forbiddenDescription="This account cannot review content."
        forbiddenTitle="This account does not have review permissions"
        onRetry={retry}
        returnTo="/workshop/review"
        scopeLabel="Review desk"
      />,
    );
    auth.snapshot = {
      status: 'authenticated',
      sessionRevision: 2,
      session: { sessionKey: 'session-a' },
    };
    view.rerender(
      <DataFailure
        error={new WorkshopDataError('http', 'unauthorized after refresh', 401)}
        forbiddenDescription="This account cannot review content."
        forbiddenTitle="This account does not have review permissions"
        onRetry={retry}
        returnTo="/workshop/review"
        scopeLabel="Review desk"
      />,
    );
    await waitFor(() => expect(auth.loadSession).toHaveBeenCalledOnce());
    expect(retry).toHaveBeenCalledOnce();
  });

  it('offers login only when the fresh browser session is absent', async () => {
    auth.snapshot = { status: 'unauthenticated', sessionRevision: 2 };

    render(
      <DataFailure
        contextDescription="Include this page link in your report."
        error={new WorkshopDataError('http', 'unauthorized', 401)}
        fallbackTitle="Review data is temporarily unavailable"
        forbiddenDescription="This account cannot review content."
        forbiddenTitle="This account does not have review permissions"
        onRetry={vi.fn()}
        returnTo="/workshop/review"
        scopeLabel="Review desk"
      />,
    );

    expect(screen.getByRole('heading', { name: 'Sign in to manage the Workshop' }))
      .toBeInTheDocument();
    expect(screen.getByRole('alert'))
      .toHaveTextContent('Review desk needs a Discord sign-in. Embedded Tavern sessions don’t count.');
    expect(screen.getByRole('button', { name: "Sign in with Discord" }))
      .toBeInTheDocument();
    expect(screen.getByRole('alert')).not.toHaveTextContent('Include this page link');
    expect(auth.loadSession).not.toHaveBeenCalled();
  });

  it('presents forbidden access without recommending another login', () => {
    const failureId = 'adaba7e9-acea-430e-a6f3-f56364f52f0d';
    render(
      <DataFailure
        contextDescription="Include this page link in your report."
        error={new WorkshopDataError('http', 'private permission detail', 403, 'FORBIDDEN', null, failureId)}
        fallbackTitle="Review data is temporarily unavailable"
        forbiddenDescription="This account cannot review content."
        forbiddenTitle="This account does not have review permissions"
        onRetry={vi.fn()}
        returnTo="/workshop/review"
        scopeLabel="Review desk"
      />,
    );

    expect(screen.getByRole('heading', { name: "This account does not have review permissions" }))
      .toBeInTheDocument();
    expect(screen.getByText('This account cannot review content.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).not.toHaveTextContent('Include this page link');
    expect(screen.queryByRole('button', { name: "Sign in with Discord" }))
      .not.toBeInTheDocument();
    // A refusal says who can help; it carries no diagnostics line.
    expect(screen.getByRole('alert')).not.toHaveTextContent(/Diagnostics/u);
    expect(screen.getByRole('alert')).not.toHaveTextContent('private permission detail');
  });

  it('draws a failed read as the page panel with a quiet diagnostics line', () => {
    const failureId = 'adaba7e9-acea-430e-a6f3-f56364f52f0d';
    render(
      <DataFailure
        error={new WorkshopDataError('http', 'private detail', 503, 'SERVICE_UNAVAILABLE', null, failureId)}
        forbiddenDescription="This account cannot review content."
        forbiddenTitle="This account does not have review permissions"
        onRetry={vi.fn()}
        pageLabel="Works"
        returnTo="/workshop/admin/packages"
        scopeLabel="Administration"
      />,
    );

    expect(screen.getByRole('heading', { name: 'Works couldn’t load' })).toBeInTheDocument();
    expect(screen.getByRole('alert'))
      .toHaveTextContent('The server didn’t answer. Your search and filters are kept; try again in a moment.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled();
    fireEvent.click(screen.getByText('Diagnostics · copy for support'));
    expect(screen.getByText(/Diagnostic ID:/u)).toBeVisible();
    expect(screen.getByText(/Diagnostic ID:/u)).toHaveTextContent(failureId);
    expect(screen.getByRole('alert')).not.toHaveTextContent('private detail');
  });

  it('retries a recoverable data failure through the shared action', () => {
    const retry = vi.fn();
    render(
      <DataFailure
        contextDescription="Include this page link in your report."
        error={new WorkshopDataError('network', 'offline')}
        fallbackTitle="Review data is temporarily unavailable"
        forbiddenDescription="This account cannot review content."
        forbiddenTitle="This account does not have review permissions"
        onRetry={retry}
        returnTo="/workshop/review"
        scopeLabel="Review desk"
      />,
    );

    expect(screen.getByRole('heading', { name: 'Review desk couldn’t load' }))
      .toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/The server didn’t answer\./u);
    expect(screen.getByRole('alert')).toHaveTextContent('Include this page link in your report.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(retry).toHaveBeenCalledOnce();
  });

  it('keeps a missing record in place when the page gives its missing state', () => {
    render(
      <DataFailure
        error={new WorkshopDataError('http', 'missing', 404)}
        forbiddenDescription="This account cannot review content."
        forbiddenTitle="This account does not have review permissions"
        missing={{
          title: 'This work isn’t here',
          description: 'It may have been deleted, or the link is wrong.',
          action: <a href="/workshop/admin/packages">Back to Works</a>,
        }}
        notFoundWhenMissing
        onRetry={vi.fn()}
        returnTo="/workshop/admin/packages/1"
        scopeLabel="Administration"
      />,
    );

    expect(screen.getByRole('heading', { name: 'This work isn’t here' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Works' }))
      .toHaveAttribute('href', '/workshop/admin/packages');
    expect(screen.queryByRole('button', { name: 'Reload' })).not.toBeInTheDocument();
  });
});

