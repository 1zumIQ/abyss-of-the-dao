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
import { getDaoyuanWikiLegalDocument } from '@daoyuan/auth/contracts';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  WorkshopBrowserAuthProvider,
  useWorkshopBrowserAuth,
} from './useWorkshopBrowserAuth';
import { WorkshopAccountSettingsDialog } from './WorkshopAccountSettingsDialog';

const ui = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);

/** Copy owned by @daoyuan/ui's account settings dialog, whose catalog isn't exported. */
const settingsCopy = { account: 'Account', signIn: 'Sign in with Discord' } as const;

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
    continueLogin: vi.fn(),
    fetchConsumer: vi.fn(async () => new Response(null, { status: 401 })),
    cancelLogin: vi.fn(),
    openTopLevelWorkshop: vi.fn(() => false),
    expireSession: vi.fn(),
    logout: vi.fn(async () => ({ kind: 'success' })),
  } as BrowserAuthFacade;
}

const PERMISSION_MISSING: BrowserAuthConsumerResult = {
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
};

const UNAUTHENTICATED: BrowserAuthConsumerResult = { kind: 'unauthenticated', reason: 'cookie-missing' };

function renderAuth(facade: BrowserAuthFacade) {
  return renderHook(() => useWorkshopBrowserAuth(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <WorkshopBrowserAuthProvider createFacade={() => facade}>{children}</WorkshopBrowserAuthProvider>
    ),
  });
}

function requestDownload(result: { current: ReturnType<typeof useWorkshopBrowserAuth> }): Promise<boolean> {
  let request!: Promise<boolean>;
  act(() => {
    request = result.current.requestConsumerAuthorization(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID);
  });
  return request;
}

/** Captures the outcome of a request without awaiting it. */
function settle(request: Promise<boolean>): { value?: boolean } {
  const outcome: { value?: boolean } = {};
  void request.then((value) => { outcome.value = value; });
  return outcome;
}

describe('Workshop browser Auth provider', () => {
  beforeEach(() => restoreWindowParent());
  afterEach(() => restoreWindowParent());

  describe('facade lifecycle', () => {
    it('starts the facade on the top-level surface and loads the session', async () => {
      const facade = createFacade(async () => UNAUTHENTICATED);

      renderAuth(facade);

      await waitFor(() => expect(facade.loadSession).toHaveBeenCalled());
      expect(facade.start).toHaveBeenCalledOnce();
      expect(facade.setSurface).toHaveBeenCalledWith('workshop-top-level');
    });

    it('stops the facade when the provider unmounts', async () => {
      const facade = createFacade(async () => UNAUTHENTICATED);
      const { unmount } = renderAuth(facade);
      await waitFor(() => expect(facade.start).toHaveBeenCalled());

      unmount();

      expect(facade.stop).toHaveBeenCalledOnce();
    });

    it('selects the Tavern iframe surface when Workshop is embedded', async () => {
      setWindowParent({ postMessage: () => undefined });
      const facade = createFacade(async () => UNAUTHENTICATED);

      renderAuth(facade);

      await waitFor(() => expect(facade.setSurface).toHaveBeenCalledWith('workshop-tavern-iframe'));
    });
  });

  describe('consumer intent', () => {
    it('opens the consumer dialog with the failure presentation and keeps the intent pending', async () => {
      const { result } = renderAuth(createFacade(async () => PERMISSION_MISSING));

      const outcome = settle(requestDownload(result));

      await waitFor(() => expect(result.current.dialog).toMatchObject({
        kind: 'consumer',
        consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
        initialErrorKey: 'permissionMissing',
      }));
      expect(outcome.value).toBeUndefined();
    });

    it('resolves the intent once reauthorization completes and closes the dialog', async () => {
      const { result } = renderAuth(createFacade(async () => PERMISSION_MISSING));
      const request = requestDownload(result);
      await waitFor(() => expect(result.current.dialog?.kind).toBe('consumer'));

      act(() => result.current.completeConsumerAuthorization());

      await expect(request).resolves.toBe(true);
      expect(result.current.dialog).toBeNull();
    });

    it('ignores a second completion after the intent resolved', async () => {
      const { result } = renderAuth(createFacade(async () => PERMISSION_MISSING));
      const request = requestDownload(result);
      await waitFor(() => expect(result.current.dialog?.kind).toBe('consumer'));
      act(() => result.current.completeConsumerAuthorization());
      await request;

      act(() => result.current.completeConsumerAuthorization());

      expect(result.current.dialog).toBeNull();
    });

    it('cancels a pending intent without starting another auth flow', async () => {
      const facade = createFacade(async () => UNAUTHENTICATED);
      const { result } = renderAuth(facade);
      const request = requestDownload(result);
      await waitFor(() => expect(result.current.dialog?.kind).toBe('consumer'));

      act(() => result.current.closeDialog());

      await expect(request).resolves.toBe(false);
      expect(facade.cancelLogin).toHaveBeenCalledOnce();
      expect(facade.startLogin).not.toHaveBeenCalled();
    });

    it.each([
      { action: 'closing', cancel: (auth: ReturnType<typeof useWorkshopBrowserAuth>) => auth.closeDialog(), dialog: undefined },
      { action: 'opening settings', cancel: (auth: ReturnType<typeof useWorkshopBrowserAuth>) => auth.openSettings('/workshop'), dialog: 'settings' },
    ])('does not reopen consumer login when $action cancels a pending capability check', async ({ cancel, dialog }) => {
      let finishCheck!: (result: BrowserAuthConsumerResult) => void;
      const { result } = renderAuth(createFacade(() => new Promise((resolve) => { finishCheck = resolve; })));
      const request = requestDownload(result);

      act(() => cancel(result.current));
      await expect(request).resolves.toBe(false);
      await act(async () => { finishCheck(UNAUTHENTICATED); });

      expect(result.current.dialog?.kind).toBe(dialog);
    });

    it('keeps a retry active when a cancelled capability check completes late', async () => {
      const checks: Array<(result: BrowserAuthConsumerResult) => void> = [];
      const { result } = renderAuth(createFacade(() => new Promise((resolve) => { checks.push(resolve); })));
      const cancelled = requestDownload(result);
      act(() => result.current.closeDialog());
      await expect(cancelled).resolves.toBe(false);

      void requestDownload(result);
      const retry = requestDownload(result);
      await act(async () => {
        checks[1]!(UNAUTHENTICATED);
        checks[0]!({ kind: 'superseded' });
      });

      expect(result.current.dialog?.kind).toBe('consumer');
      act(() => result.current.completeConsumerAuthorization());
      await expect(retry).resolves.toBe(true);
    });
  });

  it('requires an explicit login click and then resumes the captured intent', async () => {
    const loginListeners = new Set<(result: BrowserAuthLoginResult) => void>();
    const facade = createFacade(async () => PERMISSION_MISSING, loginListeners);
    const requests: Array<Promise<boolean>> = [];
    function ConsumerDialogHost() {
      const auth = useWorkshopBrowserAuth();
      return (
        <>
          <button
            type="button"
            onClick={() => {
              requests.push(auth.requestConsumerAuthorization(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID));
            }}
          >
            install
          </button>
          {auth.dialog ? (
            <WorkshopAccountSettingsDialog reportingAvailable={false}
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
    render(
      <WorkshopBrowserAuthProvider createFacade={() => facade}>
        <ConsumerDialogHost />
      </WorkshopBrowserAuthProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'install' }));
    expect(await screen.findByRole('button', {
      name: ui('viewFeedback', { label: settingsCopy.account, tone: ui('error') }),
    })).toBeInTheDocument();
    expect(facade.startLogin).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(getDaoyuanWikiLegalDocument('en').title, 'u') }));
    fireEvent.click(screen.getByRole('button', { name: settingsCopy.signIn }));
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

    await expect(requests[0]).resolves.toBe(true);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});
