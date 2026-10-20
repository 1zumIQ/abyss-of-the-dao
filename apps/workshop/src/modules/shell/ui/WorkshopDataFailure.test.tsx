/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

import { WorkshopDataError } from '@/modules/client-data';

import { WorkshopDataFailure } from './WorkshopDataFailure';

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

vi.mock('./WorkshopLoginAction', () => ({
  WorkshopLoginAction: ({ children = 'Sign in with Discord', secondaryAction }: { children?: string; secondaryAction?: ReactNode }) => (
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

describe('WorkshopDataFailure', () => {
  it('reconciles an authenticated 401 once and never falls back to a login claim', async () => {
    auth.loadSession.mockResolvedValue({
      kind: 'authenticated',
      session: { sessionKey: 'session-a' },
    });
    const retry = vi.fn(async () => {
      throw new WorkshopDataError('http', 'still unauthorized', 401);
    });
    const view = render(
      <WorkshopDataFailure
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
      <WorkshopDataFailure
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
      <WorkshopDataFailure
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
      <WorkshopDataFailure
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

    expect(screen.getByRole('heading', { name: 'Sign in to continue to Review desk' }))
      .toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Sign in with Discord" }))
      .toBeInTheDocument();
    expect(screen.getByRole('alert')).not.toHaveTextContent('Include this page link');
    expect(auth.loadSession).not.toHaveBeenCalled();
  });

  it('presents forbidden access without recommending another login', () => {
    const failureId = 'adaba7e9-acea-430e-a6f3-f56364f52f0d';
    render(
      <WorkshopDataFailure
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
    fireEvent.click(screen.getByText('Diagnostics'));
    expect(screen.getByText(/Diagnostic ID:/u)).toBeVisible();
    expect(screen.getByText(/Diagnostic ID:/u)).toHaveTextContent(failureId);
    expect(screen.getByText(/Diagnostic ID:/u)).toHaveTextContent('FORBIDDEN');
    expect(screen.getByRole('alert')).not.toHaveTextContent('private permission detail');
  });

  it('retries a recoverable data failure through the shared action', () => {
    const retry = vi.fn();
    render(
      <WorkshopDataFailure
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

    expect(screen.getByRole('heading', { name: /Could not connect to Review desk/u }))
      .toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/connection.*reload/iu);
    expect(screen.getByRole('alert')).toHaveTextContent('Include this page link in your report.');
    fireEvent.click(screen.getByRole('button', { name: "Reload" }));

    expect(retry).toHaveBeenCalledOnce();
  });
});
