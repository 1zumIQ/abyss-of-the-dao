/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  discordAuthStartRequestCodec,
  decodeEmbedCookieProbeRequest,
  decodeExternalAuthAttemptCreateRequest,
  decodeExternalAuthAttemptResultRequest,
  encodeEmbedCookieProbeResponse,
  encodeExternalAuthAttemptCreateResponse,
  encodeExternalAuthAttemptResultResponse,
  getDaoyuanWikiLegalDocument,
  type ExternalAuthAttemptCreateRequest,
} from '@daoyuan/auth/contracts';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
  type MockedFunction,
} from 'vitest';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';

import { authenticatedSessionResponse, PROFILE_NAME } from '../../testing/session';
import { AccessGateState, workshopAccessMessages } from '@daoyuan/workshop-client/access-gate';
import { DataFailure } from './DataFailure';
import { WorkshopAccountSettingsDialog } from './WorkshopAccountSettingsDialog';
import { LoginAction } from './LoginAction';
import { messages } from './messages';
import { WorkshopBrowserAuthProvider, useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';

vi.mock('next/navigation', () => ({
  useRouter: vi.fn(),
}));

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const ui = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);

/** The settings dialog's sign-in label, owned by @daoyuan/ui's unexported account settings catalog. */
const SETTINGS_SIGN_IN = 'Sign in with Discord';
const INLINE_SIGN_IN = t('workshoploginaction.signInWithDiscord');
const CONTINUE_TO_DISCORD = t('workshopaccountsettingsdialog.continueDiscordSignIn');

const legalDocument = getDaoyuanWikiLegalDocument('en');

type WorkshopRouter = Pick<ReturnType<typeof useRouter>, 'refresh'>;
const mockUseRouter = useRouter as unknown as MockedFunction<() => WorkshopRouter>;
const originalParentDescriptor = Object.getOwnPropertyDescriptor(window, 'parent');

function unauthenticatedSessionResponse(): Response {
  return Response.json({
    schemaVersion: 2,
    data: { authenticated: false, reason: 'cookie-missing' },
  });
}

function availableCookieProbe(init?: RequestInit): Response {
  const request = decodeEmbedCookieProbeRequest(JSON.parse(String(init?.body)));
  return Response.json(encodeEmbedCookieProbeResponse(request?.operation === 'issue'
    ? { operation: 'issued', challenge: 'c'.repeat(43) }
    : { operation: 'confirmed', cookieRoundTrip: 'available' }));
}

function captureSubmittedStarts() {
  const requests: Array<ReturnType<typeof discordAuthStartRequestCodec.decode>['data']> = [];
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    expect(this.method).toBe('post');
    expect(new URL(this.action).pathname).toBe('/api/auth/discord/start');
    expect(this.target).toBe('_self');
    const value = new FormData(this).get('request');
    const request = discordAuthStartRequestCodec.decode(JSON.parse(String(value))).data;
    if (!request) throw new Error('Expected a current Discord start form');
    requests.push(request);
  });
  return requests;
}

function cookieRelayFixture({ signedIn = false } = {}) {
  const forms = captureSubmittedStarts();
  const navigations: URL[] = [];
  const attempts: Array<ExternalAuthAttemptCreateRequest & { attemptId: string }> = [];
  let authenticated = signedIn;
  let completeResult: (() => void) | undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    navigations.push(new URL(this.href));
  });
  vi.stubGlobal('fetch', vi.fn(async (input, init) => {
    if (String(input) === '/api/auth/embed/cookie-probe') return availableCookieProbe(init);
    if (String(input) === '/api/auth/session') {
      return authenticated ? authenticatedSessionResponse() : unauthenticatedSessionResponse();
    }
    if (String(input) === '/api/auth/embed/external/attempt') {
      const request = decodeExternalAuthAttemptCreateRequest(JSON.parse(String(init?.body)));
      if (!request) throw new Error('Expected a current external attempt request');
      const attemptId = String(attempts.length + 1).padStart(32, 'a');
      attempts.push({ ...request, attemptId });
      const query = new URLSearchParams({ surface: 'embed', mode: 'external', returnTo: request.returnTo, attemptId });
      return Response.json(encodeExternalAuthAttemptCreateResponse({
        attemptId, pollSecret: 'p'.repeat(43),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        startUrl: `${window.location.origin}/api/auth/discord/start?${query}`,
      }));
    }
    if (String(input) === '/api/auth/embed/external/attempt/result') {
      const request = decodeExternalAuthAttemptResultRequest(JSON.parse(String(init?.body)));
      if (!request || request.pollSecret !== 'p'.repeat(43)
        || !attempts.some((attempt) => attempt.attemptId === request.attemptId)) {
        throw new Error('Expected a bound external result request');
      }
      return new Promise<Response>((resolve) => {
        completeResult = () => {
          authenticated = true;
          resolve(Response.json(encodeExternalAuthAttemptResultResponse({ status: 'succeeded' })));
        };
      });
    }
    throw new Error(`Unexpected request ${String(input)} ${String(init?.method)}`);
  }));
  /** Waits until the page polls for the result; the returned function answers that poll. */
  async function pendingResult() {
    return waitFor(() => {
      if (!completeResult) throw new Error('The page has not polled for the result yet');
      return completeResult;
    });
  }
  return {
    forms, navigations, attempts,
    pendingResult,
    complete: async () => {
      const complete = await pendingResult();
      await act(async () => { complete(); });
    },
  };
}

async function acceptAndLogin(signIn = INLINE_SIGN_IN) {
  await act(async () => {
    fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(legalDocument.title, 'u') }));
    fireEvent.click(screen.getByRole('button', { name: signIn }));
  });
}

async function continueToDiscord() {
  const continuation = await screen.findByRole('button', { name: CONTINUE_TO_DISCORD });
  await act(async () => { fireEvent.click(continuation); });
}

function denyStorageAccess() {
  const requestStorageAccess = vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError'));
  Object.defineProperty(document, 'requestStorageAccess', {
    configurable: true,
    value: requestStorageAccess,
  });
  return requestStorageAccess;
}

function embedInIframe(): void {
  Object.defineProperty(window, 'parent', { configurable: true, value: {} });
}

function SettingsHost() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open settings</button>
      <WorkshopAccountSettingsDialog reportingAvailable={false} open={open} onOpenChange={setOpen} returnTo="/workshop" />
    </>
  );
}

function SharedLoginSurfaces({ inlineVisible }: { inlineVisible: boolean }) {
  const auth = useWorkshopBrowserAuth();
  return (
    <>
      <button type="button" onClick={() => auth.openSettings('/workshop')}>Open account</button>
      {inlineVisible ? <LoginAction returnTo="/workshop" /> : null}
      {auth.dialog ? (
        <WorkshopAccountSettingsDialog reportingAvailable={false}
          open
          onOpenChange={(open) => { if (!open) auth.closeDialog(); }}
          returnTo={auth.dialog.returnTo}
        />
      ) : null}
    </>
  );
}

describe('Workshop login surfaces', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (originalParentDescriptor) Object.defineProperty(window, 'parent', originalParentDescriptor);
    Reflect.deleteProperty(document, 'requestStorageAccess');
    Reflect.deleteProperty(document, 'hasStorageAccess');
  });

  describe('top-level login', () => {
    const RETURN_TO = '/workshop/admin/packages?status=active#current';

    async function renderTopLevelLogin(preserveDocument?: boolean) {
      const refresh = vi.fn();
      mockUseRouter.mockReturnValue({ refresh });
      const relay = cookieRelayFixture();
      await act(async () => {
        render(
          <WorkshopBrowserAuthProvider>
            <LoginAction preserveDocument={preserveDocument} returnTo={RETURN_TO} />
          </WorkshopBrowserAuthProvider>,
        );
      });
      return { refresh, relay };
    }

    it('requires legal consent before starting', async () => {
      const { relay } = await renderTopLevelLogin();

      expect(screen.getByRole('button', { name: INLINE_SIGN_IN })).toBeDisabled();
      expect(screen.getByRole('link', { name: legalDocument.title }))
        .toHaveAttribute('href', legalDocument.href);
      expect(relay.forms).toHaveLength(0);
    });

    it('leaves a disposable page through one redirect with the full return target', async () => {
      const { relay } = await renderTopLevelLogin();

      await acceptAndLogin();

      expect(relay.forms).toEqual([{
        surface: 'prompt',
        mode: 'redirect',
        returnTo: RETURN_TO,
        legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      }]);
      expect(relay.attempts).toHaveLength(0);
    });

    it('keeps a page with live work, refreshes its data and asks for fresh consent', async () => {
      const { refresh, relay } = await renderTopLevelLogin(true);

      await acceptAndLogin();
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
      await continueToDiscord();

      expect(relay.forms).toHaveLength(0);
      expect(relay.attempts).toEqual([expect.objectContaining({ returnTo: RETURN_TO })]);
      expect(relay.navigations).toHaveLength(1);
      expect(refresh).not.toHaveBeenCalled();

      await relay.complete();

      await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      expect(screen.getByRole('checkbox')).not.toBeChecked();
      expect(screen.getByRole('button', { name: INLINE_SIGN_IN })).toBeDisabled();
    });
  });

  describe('in place of a private read that answered 401', () => {
    async function renderFailedRead(signedIn: boolean, onRetry: () => Promise<unknown>) {
      mockUseRouter.mockReturnValue({ refresh: vi.fn() });
      const relay = cookieRelayFixture({ signedIn });
      await act(async () => {
        render(
          <WorkshopBrowserAuthProvider>
            <DataFailure
              error={new WorkshopDataError('http-status', 'unauthorized', 401)}
              forbiddenDescription=""
              forbiddenTitle=""
              onRetry={onRetry}
              preserveDocument
              returnTo="/workshop/review"
              scopeLabel="Review desk"
            />
          </WorkshopBrowserAuthProvider>,
        );
      });
      return relay;
    }

    it('keeps the sign-in through its own session reads, then retries the read', async () => {
      const onRetry = vi.fn(async () => undefined);
      const relay = await renderFailedRead(false, onRetry);

      await acceptAndLogin();
      await continueToDiscord();
      expect(relay.navigations).toHaveLength(1);
      expect(onRetry).not.toHaveBeenCalled();
      await relay.complete();

      await waitFor(() => expect(onRetry).toHaveBeenCalledOnce());
    });

    it('replaces a session that the server no longer accepts', async () => {
      const relay = await renderFailedRead(true, () => Promise.reject(new Error('still unauthorized')));
      const signInAgain = t('workshopauthenticationfailure.signInAgain');
      await screen.findByRole('button', { name: signInAgain });

      await acceptAndLogin(signInAgain);
      await continueToDiscord();

      expect(relay.navigations).toHaveLength(1);
    });
  });

  describe('link prepared by the terms checkbox', () => {
    async function acceptTerms() {
      await act(async () => {
        fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(legalDocument.title, 'u') }));
      });
    }

    it.each([
      ['inline', <LoginAction key="inline" preserveDocument returnTo="/workshop" />, INLINE_SIGN_IN],
      ['settings', <SettingsHost key="settings" />, SETTINGS_SIGN_IN],
    ] as const)('opens Discord from the %s sign-in click, and never after the terms are declined', async (_surface, login, signIn) => {
      mockUseRouter.mockReturnValue({ refresh: vi.fn() });
      const relay = cookieRelayFixture();
      await act(async () => { render(<WorkshopBrowserAuthProvider>{login}</WorkshopBrowserAuthProvider>); });

      await acceptTerms();
      await waitFor(() => expect(relay.attempts).toHaveLength(1));
      await acceptTerms();
      expect(screen.getByRole('checkbox')).not.toBeChecked();
      expect(screen.getByRole('button', { name: signIn })).toBeDisabled();

      await acceptTerms();
      await waitFor(() => expect(relay.attempts).toHaveLength(2));
      expect(screen.getByRole('checkbox')).toBeChecked();
      expect(relay.navigations).toEqual([]);

      await act(async () => { fireEvent.click(screen.getByRole('button', { name: signIn })); });
      expect(relay.navigations.map((url) => url.searchParams.get('attemptId')))
        .toEqual([relay.attempts[1]!.attemptId]);
    });
  });

  describe('inline cancellation', () => {
    async function renderWithSecondaryAction() {
      const refresh = vi.fn();
      const retry = vi.fn();
      mockUseRouter.mockReturnValue({ refresh });
      const relay = cookieRelayFixture();
      await act(async () => {
        render(
          <WorkshopBrowserAuthProvider>
            <LoginAction
              preserveDocument
              returnTo="/workshop"
              secondaryAction={<button type="button" onClick={retry}>Reload data</button>}
            />
          </WorkshopBrowserAuthProvider>,
        );
      });
      return { refresh, retry, relay };
    }

    it('hides the secondary action while signing in', async () => {
      await renderWithSecondaryAction();
      expect(screen.getByRole('button', { name: 'Reload data' })).toBeEnabled();

      await acceptAndLogin();

      expect(screen.queryByRole('button', { name: 'Reload data' })).not.toBeInTheDocument();
    });

    it('returns to the idle state with fresh consent', async () => {
      const { retry } = await renderWithSecondaryAction();
      await acceptAndLogin();

      fireEvent.click(screen.getByRole('button', { name: t('workshoploginaction.cancelSignIn') }));

      fireEvent.click(screen.getByRole('button', { name: 'Reload data' }));
      expect(retry).toHaveBeenCalledOnce();
      expect(screen.getByRole('checkbox')).not.toBeChecked();
      expect(screen.getByRole('button', { name: INLINE_SIGN_IN })).toBeDisabled();
      expect(screen.queryByRole('button', { name: t('workshoploginaction.cancelSignIn') })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: t('workshopaccountsettingsdialog.authorizationCompleteContinue') }))
        .not.toBeInTheDocument();
    });

    it('ignores a late result from the cancelled attempt', async () => {
      const { refresh, relay } = await renderWithSecondaryAction();
      await acceptAndLogin();
      await continueToDiscord();
      const complete = await relay.pendingResult();
      fireEvent.click(screen.getByRole('button', { name: t('workshoploginaction.cancelSignIn') }));

      await act(async () => { complete(); });

      expect(refresh).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: INLINE_SIGN_IN })).toBeDisabled();
    });

    it('starts a new attempt after fresh consent', async () => {
      const { relay } = await renderWithSecondaryAction();
      await acceptAndLogin();
      await screen.findByRole('button', { name: CONTINUE_TO_DISCORD });
      fireEvent.click(screen.getByRole('button', { name: t('workshoploginaction.cancelSignIn') }));

      await acceptAndLogin();
      await screen.findByRole('button', { name: CONTINUE_TO_DISCORD });

      expect(relay.attempts).toHaveLength(2);
      expect(relay.attempts[1]!.attemptId).not.toBe(relay.attempts[0]!.attemptId);
    });
  });

  describe('pending storage access', () => {
    async function renderPendingStorageAccess() {
      embedInIframe();
      mockUseRouter.mockReturnValue({ refresh: vi.fn() });
      const relay = cookieRelayFixture();
      const storageAccess: { resolve?: () => void } = {};
      Object.defineProperty(document, 'requestStorageAccess', {
        configurable: true,
        value: vi.fn(() => new Promise<void>((resolve) => { storageAccess.resolve = resolve; })),
      });
      await act(async () => {
        render(
          <WorkshopBrowserAuthProvider>
            <LoginAction returnTo="/workshop" />
          </WorkshopBrowserAuthProvider>,
        );
      });
      await acceptAndLogin();
      return { relay, storageAccess };
    }

    it('shows a busy connecting button', async () => {
      await renderPendingStorageAccess();

      const connecting = screen.getByRole('button', { name: t('workshoploginaction.connectingToDiscord') });
      expect(connecting).toBeDisabled();
      expect(connecting).toHaveAttribute('aria-busy', 'true');
    });

    it('cancels without submitting when storage access resolves later', async () => {
      const { relay, storageAccess } = await renderPendingStorageAccess();

      fireEvent.click(screen.getByRole('button', { name: t('workshoploginaction.cancelSignIn') }));
      await act(async () => { storageAccess.resolve?.(); });

      expect(relay.attempts).toHaveLength(0);
      expect(screen.getByRole('checkbox')).not.toBeChecked();
      expect(screen.getByRole('button', { name: INLINE_SIGN_IN })).toBeDisabled();
      expect(screen.queryByRole('button', { name: t('workshoploginaction.cancelSignIn') })).not.toBeInTheDocument();
    });
  });

  describe.each([
    {
      surface: 'inline',
      signIn: INLINE_SIGN_IN,
      element: () => <LoginAction returnTo="/workshop" />,
      expectConfirmed: async (refresh: ReturnType<typeof vi.fn>) => {
        await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
      },
    },
    {
      surface: 'settings',
      signIn: SETTINGS_SIGN_IN,
      element: () => (
        <WorkshopAccountSettingsDialog reportingAvailable={false} open onOpenChange={() => undefined} returnTo="/workshop" />
      ),
      expectConfirmed: async () => {
        expect(await screen.findByText(PROFILE_NAME)).toBeInTheDocument();
      },
    },
  ])('iframe login from the $surface surface after storage access is denied', ({ signIn, element, expectConfirmed }) => {
    async function startDeniedLogin() {
      embedInIframe();
      const refresh = vi.fn();
      mockUseRouter.mockReturnValue({ refresh });
      const relay = cookieRelayFixture();
      const requestStorageAccess = denyStorageAccess();
      await act(async () => {
        render(<WorkshopBrowserAuthProvider>{element()}</WorkshopBrowserAuthProvider>);
      });
      expect(screen.getByRole('button', { name: signIn })).toBeDisabled();
      await acceptAndLogin(signIn);
      return { refresh, relay, requestStorageAccess };
    }

    it('waits for the continuation instead of leaving the page', async () => {
      const { relay } = await startDeniedLogin();

      expect(await screen.findByRole('button', { name: CONTINUE_TO_DISCORD }))
        .toBeEnabled();
      expect(relay.forms).toHaveLength(0);
      expect(relay.navigations).toHaveLength(0);
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    });

    it('navigates to the consented external attempt on continuation', async () => {
      const { refresh, relay } = await startDeniedLogin();

      await continueToDiscord();

      expect(relay.attempts).toEqual([expect.objectContaining({
        returnTo: '/workshop', legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
      })]);
      expect(relay.navigations).toHaveLength(1);
      expect(relay.navigations[0]?.pathname).toBe('/api/auth/discord/start');
      expect(relay.navigations[0]?.searchParams.get('attemptId')).toBe(relay.attempts[0]?.attemptId);
      expect(refresh).not.toHaveBeenCalled();
    });

    it('confirms the relayed session without prompting for storage access again', async () => {
      const { refresh, relay, requestStorageAccess } = await startDeniedLogin();
      await continueToDiscord();
      expect(screen.queryByRole('button', { name: t('workshopaccountsettingsdialog.authorizationCompleteContinue') }))
        .not.toBeInTheDocument();

      await relay.complete();

      await expectConfirmed(refresh);
      expect(requestStorageAccess).toHaveBeenCalledTimes(1);
      expect(relay.forms).toHaveLength(0);
      expect(relay.navigations).toHaveLength(1);
    });
  });

  it.each([false, true])('refreshes the access gate once after iframe sign-in (already signed in: %s)', async (signedIn) => {
    embedInIframe();
    const refresh = vi.fn();
    mockUseRouter.mockReturnValue({ refresh });
    const relay = cookieRelayFixture({ signedIn });
    denyStorageAccess();
    await act(async () => {
      render(
        <WorkshopBrowserAuthProvider>
          <AccessGateState allowAccountSwitch homeOrigin={null} returnTo="/workshop" state={signedIn ? 'denied' : 'preparing'} />
        </WorkshopBrowserAuthProvider>,
      );
    });
    // A session already present on mount is an independent change.
    refresh.mockClear();
    await acceptAndLogin(translate(workshopAccessMessages, 'en', signedIn ? 'switchAccount' : 'signIn'));
    await continueToDiscord();
    await relay.complete();
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  });

  describe('closing a settings continuation', () => {
    async function closeDuringContinuation() {
      embedInIframe();
      const relay = cookieRelayFixture();
      const requestStorageAccess = denyStorageAccess();
      await act(async () => {
        render(<WorkshopBrowserAuthProvider><SettingsHost /></WorkshopBrowserAuthProvider>);
      });
      await acceptAndLogin(SETTINGS_SIGN_IN);
      await screen.findByRole('button', { name: CONTINUE_TO_DISCORD });
      fireEvent.click(screen.getByRole('button', { name: ui('close') }));
      return { relay, requestStorageAccess };
    }

    it('cancels the continuation', async () => {
      const { relay } = await closeDuringContinuation();

      expect(screen.queryByRole('button', { name: CONTINUE_TO_DISCORD }))
        .not.toBeInTheDocument();
      expect(relay.forms).toHaveLength(0);
      expect(relay.navigations).toHaveLength(0);
    });

    it('requires fresh consent when reopened', async () => {
      await closeDuringContinuation();

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));
      });

      expect(screen.getByRole('checkbox')).not.toBeChecked();
      expect(screen.getByRole('button', { name: SETTINGS_SIGN_IN })).toBeDisabled();
    });

    it('starts a new attempt with a new storage access prompt when reopened', async () => {
      const { relay, requestStorageAccess } = await closeDuringContinuation();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Open settings' }));
      });

      await acceptAndLogin(SETTINGS_SIGN_IN);

      expect(requestStorageAccess).toHaveBeenCalledTimes(2);
      expect(relay.attempts).toHaveLength(2);
      expect(relay.attempts[1]?.attemptId).not.toBe(relay.attempts[0]?.attemptId);
    });
  });

  it.each([false, true])('keeps a settings attempt alive when the inline surface unmounts (started inline earlier: %s)', async (startInline) => {
    embedInIframe();
    mockUseRouter.mockReturnValue({ refresh: vi.fn() });
    const relay = cookieRelayFixture();
    denyStorageAccess();
    const view = render(
      <WorkshopBrowserAuthProvider><SharedLoginSurfaces inlineVisible /></WorkshopBrowserAuthProvider>,
    );
    if (startInline) await acceptAndLogin();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Open account' }));
    });
    expect(screen.getByRole('button', { name: SETTINGS_SIGN_IN })).toBeDisabled();
    await acceptAndLogin(SETTINGS_SIGN_IN);
    const continuation = await screen.findByRole('button', { name: CONTINUE_TO_DISCORD });

    view.rerender(
      <WorkshopBrowserAuthProvider><SharedLoginSurfaces inlineVisible={false} /></WorkshopBrowserAuthProvider>,
    );
    await act(async () => { fireEvent.click(continuation); });

    expect(relay.forms).toHaveLength(0);
    expect(relay.navigations).toHaveLength(1);
    expect(screen.queryByRole('button', { name: t('workshopaccountsettingsdialog.authorizationCompleteContinue') }))
      .not.toBeInTheDocument();
    await relay.complete();
    expect(await screen.findByText(PROFILE_NAME)).toBeInTheDocument();
  });
});
