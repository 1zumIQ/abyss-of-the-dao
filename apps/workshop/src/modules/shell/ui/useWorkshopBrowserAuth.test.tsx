/** @vitest-environment jsdom */

import type {
  BrowserAuthConsumerResult,
  BrowserAuthFacade,
  BrowserAuthLoginResult,
  BrowserAuthSnapshot,
} from '@daoyuan/auth/browser';
import {
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  WorkshopBrowserAuthProvider,
  useWorkshopBrowserAuth,
} from './useWorkshopBrowserAuth';
import { WorkshopAccountSettingsDialog } from './WorkshopAccountSettingsDialog';

const originalParentDescriptor = Object.getOwnPropertyDescriptor(
  window,
  'parent',
);

function setWindowParent(value: unknown): void {
  Object.defineProperty(window, 'parent', {
    configurable: true,
    value,
  });
}

function restoreWindowParent(): void {
  if (originalParentDescriptor) {
    Object.defineProperty(window, 'parent', originalParentDescriptor);
  } else {
    Reflect.deleteProperty(window, 'parent');
  }
}

const INITIAL_SNAPSHOT: BrowserAuthSnapshot = Object.freeze({
  status: 'unauthenticated',
  sessionRevision: 0,
  consumerAuthorizations: Object.freeze([]),
  flow: Object.freeze({ generation: 0, phase: 'idle' }),
});

function createFacade(
  requireConsumer: () => Promise<BrowserAuthConsumerResult>,
  loginListeners = new Set<(result: BrowserAuthLoginResult) => void>(),
): BrowserAuthFacade {
  const listeners = new Set<() => void>();
  return {
    start: vi.fn(),
    stop: vi.fn(),
    setSurface: vi.fn(),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeSessionChanges: vi.fn(() => () => undefined),
    subscribeLoginResults(listener) {
      loginListeners.add(listener);
      return () => loginListeners.delete(listener);
    },
    getSnapshot: () => INITIAL_SNAPSHOT,
    loadSession: vi.fn(async () => ({
      kind: 'unauthenticated',
      reason: 'missing',
    })),
    requireSession: vi.fn(async () => ({
      kind: 'unauthenticated',
      reason: 'missing',
    })),
    requireConsumer: vi.fn(requireConsumer),
    startLogin: vi.fn(),
    startConsumerLogin: vi.fn(),
    continueLogin: vi.fn(),
    fetchConsumer: vi.fn(async () => new Response(null, { status: 401 })),
    cancelLogin: vi.fn(),
    openTopLevelWorkshop: vi.fn(() => false),
    expireSession: vi.fn(),
    logout: vi.fn(async () => ({ kind: 'success' })),
  } as BrowserAuthFacade;
}

function ConsumerProbe() {
  const auth = useWorkshopBrowserAuth();
  const [result, setResult] = useState('idle');

  return (
    <>
      <button
        type="button"
        onClick={() => {
          void auth.requestConsumerAuthorization(
            WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
          ).then((authorized) => setResult(String(authorized)));
        }}
      >
        require
      </button>
      <button type="button" onClick={auth.completeConsumerAuthorization}>
        complete
      </button>
      <button type="button" onClick={auth.closeDialog}>
        close
      </button>
      <button type="button" onClick={() => auth.openSettings('/workshop')}>settings</button>
      <output aria-label="Authorization result" data-testid="result">{result}</output>
      <output aria-label="Active dialog" data-testid="dialog">{auth.dialog?.kind ?? 'closed'}</output>
      <output data-testid="error">
        {auth.dialog?.kind === 'consumer'
          ? auth.dialog.initialErrorKey ?? 'none'
          : 'none'}
      </output>
    </>
  );
}

function ConsumerDialogHost() {
  const auth = useWorkshopBrowserAuth();
  const [result, setResult] = useState('idle');
  return (
    <>
      <button
        type="button"
        onClick={() => {
          void auth.requestConsumerAuthorization(
            WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
          ).then((authorized) => setResult(String(authorized)));
        }}
      >
        install
      </button>
      <output data-testid="install-result">{result}</output>
      {auth.dialog ? (
        <WorkshopAccountSettingsDialog
          open
          onOpenChange={(open) => {
            if (!open) auth.closeDialog();
          }}
          returnTo={auth.dialog.returnTo}
          {...(auth.dialog.kind === 'consumer'
            ? {
                consumerPolicyId: auth.dialog.consumerPolicyId,
                initialErrorKey: auth.dialog.initialErrorKey,
                onConsumerAuthorized: auth.completeConsumerAuthorization,
              }
            : {})}
        />
      ) : null}
    </>
  );
}

describe('Workshop browser Auth provider', () => {
  beforeEach(() => restoreWindowParent());
  afterEach(() => restoreWindowParent());

  it('loads the initial browser session when the provider starts', async () => {
    const facade = createFacade(async () => ({
      kind: 'unauthenticated',
      reason: 'cookie-missing',
    }));
    const { unmount } = render(
      <WorkshopBrowserAuthProvider createFacade={() => facade}>
        <ConsumerProbe />
      </WorkshopBrowserAuthProvider>,
    );

    await waitFor(() => expect(facade.loadSession).toHaveBeenCalledTimes(1));
    expect(facade.start).toHaveBeenCalledTimes(1);
    expect(facade.setSurface).toHaveBeenCalledWith('workshop-top-level');

    unmount();
    expect(facade.stop).toHaveBeenCalledTimes(1);
  });

  it('selects the Tavern iframe Auth surface when Workshop is embedded', async () => {
    setWindowParent({ postMessage: () => undefined });
    const facade = createFacade(async () => ({
      kind: 'unauthenticated',
      reason: 'cookie-missing',
    }));
    render(
      <WorkshopBrowserAuthProvider createFacade={() => facade}>
        <ConsumerProbe />
      </WorkshopBrowserAuthProvider>,
    );

    await waitFor(() => expect(facade.setSurface)
      .toHaveBeenCalledWith('workshop-tavern-iframe'));
  });

  it('retains one consumer intent until explicit reauthorization completes once', async () => {
    const requireConsumer = vi.fn(async (): Promise<BrowserAuthConsumerResult> => ({
      kind: 'failure',
      failure: {
        kind: 'terminal',
        stage: 'grant-exchange',
        reason: 'consumer-not-authorized',
      },
      presentation: {
        severity: 'error',
        messageKey: 'permissionMissing',
        actions: ['restart-login'],
      },
    }));
    const facade = createFacade(requireConsumer);
    render(
      <WorkshopBrowserAuthProvider createFacade={() => facade}>
        <ConsumerProbe />
      </WorkshopBrowserAuthProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'require' }));
    await waitFor(() => expect(screen.getByTestId('dialog'))
      .toHaveTextContent('consumer'));
    expect(screen.getByTestId('error'))
      .toHaveTextContent('permissionMissing');
    expect(screen.getByTestId('result')).toHaveTextContent('idle');
    expect(requireConsumer).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'complete' }));
    await waitFor(() => expect(screen.getByTestId('result'))
      .toHaveTextContent('true'));
    expect(screen.getByTestId('dialog')).toHaveTextContent('closed');

    fireEvent.click(screen.getByRole('button', { name: 'complete' }));
    expect(screen.getByTestId('result')).toHaveTextContent('true');
  });

  it('cancels a pending consumer intent without starting another auth flow', async () => {
    const facade = createFacade(async () => ({
      kind: 'unauthenticated',
      reason: 'cookie-missing',
    }));
    render(
      <WorkshopBrowserAuthProvider createFacade={() => facade}>
        <ConsumerProbe />
      </WorkshopBrowserAuthProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'require' }));
    await waitFor(() => expect(screen.getByTestId('dialog'))
      .toHaveTextContent('consumer'));
    fireEvent.click(screen.getByRole('button', { name: 'close' }));

    await waitFor(() => expect(screen.getByTestId('result'))
      .toHaveTextContent('false'));
    expect(facade.cancelLogin).toHaveBeenCalledTimes(1);
    expect(facade.startLogin).not.toHaveBeenCalled();
  });

  it.each(['close', 'settings'] as const)(
    'does not reopen consumer login when %s cancels a pending capability check',
    async (action) => {
      let finishCheck!: (result: BrowserAuthConsumerResult) => void;
      const facade = createFacade(() => new Promise((resolve) => { finishCheck = resolve; }));
      render(
        <WorkshopBrowserAuthProvider createFacade={() => facade}>
          <ConsumerProbe />
        </WorkshopBrowserAuthProvider>,
      );
      fireEvent.click(screen.getByRole('button', { name: 'require' }));
      fireEvent.click(screen.getByRole('button', { name: action }));
      await waitFor(() => expect(screen.getByRole('status', { name: 'Authorization result' })).toHaveTextContent('false'));
      await act(async () => {
        finishCheck({ kind: 'unauthenticated', reason: 'cookie-missing' });
      });
      expect(screen.getByRole('status', { name: 'Active dialog' })).toHaveTextContent(action === 'settings' ? 'settings' : 'closed');
    },
  );

  it('keeps a retry active when a cancelled capability check completes late', async () => {
    const checks: Array<(result: BrowserAuthConsumerResult) => void> = [];
    const facade = createFacade(() => new Promise((resolve) => { checks.push(resolve); }));
    render(
      <WorkshopBrowserAuthProvider createFacade={() => facade}>
        <ConsumerProbe />
      </WorkshopBrowserAuthProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'require' }));
    fireEvent.click(screen.getByRole('button', { name: 'close' }));
    await waitFor(() => expect(screen.getByRole('status', { name: 'Authorization result' })).toHaveTextContent('false'));
    fireEvent.click(screen.getByRole('button', { name: 'require' }));
    fireEvent.click(screen.getByRole('button', { name: 'require' }));
    await act(async () => {
      checks[1]!({ kind: 'unauthenticated', reason: 'cookie-missing' });
      checks[0]!({ kind: 'superseded' });
    });
    expect(screen.getByRole('status', { name: 'Active dialog' })).toHaveTextContent('consumer');
    fireEvent.click(screen.getByRole('button', { name: 'complete' }));
    await waitFor(() => expect(screen.getByRole('status', { name: 'Authorization result' })).toHaveTextContent('true'));
  });

  it('requires an explicit login click and then resumes the captured intent', async () => {
    const loginListeners = new Set<(result: BrowserAuthLoginResult) => void>();
    const facade = createFacade(async () => ({
      kind: 'failure',
      failure: {
        kind: 'terminal',
        stage: 'grant-exchange',
        reason: 'consumer-not-authorized',
      },
      presentation: {
        severity: 'error',
        messageKey: 'permissionMissing',
        actions: ['restart-login'],
      },
    }), loginListeners);
    render(
      <WorkshopBrowserAuthProvider createFacade={() => facade}>
        <ConsumerDialogHost />
      </WorkshopBrowserAuthProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'install' }));
    expect(await screen.findByRole('button', { name: 'View Account error' }))
      .toBeInTheDocument();
    expect(facade.startLogin).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('checkbox', { name: /I have read and agree to/u }));
    fireEvent.click(screen.getByRole('button', { name: "Sign in with Discord" }));
    act(() => {
      for (const listener of loginListeners) {
        listener({
          kind: 'authorized',
          intent: 'prompt',
          authorization: {
            consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
            authorizationId: 'generation-1',
            expiresAt: '2026-08-24T08:00:00.000Z',
          },
          context: {
            kind: 'dpop-consumer',
            transport: 'dpop',
            authorizationClass: 'consumer',
            consumerPolicyId:
              WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
          },
        });
      }
    });

    await waitFor(() => expect(screen.getByTestId('install-result'))
      .toHaveTextContent('true'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
