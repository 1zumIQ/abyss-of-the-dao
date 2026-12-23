/** @vitest-environment jsdom */

import {
  createBrowserAuthFacade,
  getAuthMessage,
  type BrowserAuthFacadeOptions,
} from '@daoyuan/auth/browser';
import {
  DAOYUAN_WIKI_LEGAL_VERSION,
  DPOP_GRANT_AUDIENCE,
  DPOP_GRANT_SCHEMA_VERSION,
  DPOP_GRANT_TTL_SECONDS,
  DPOP_GRANT_TYPE,
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  getDaoyuanWikiLegalDocument,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';

import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { accountSettingsMessages, diagnosticsMessages, errorReportingMessages, uiMessages } from '@daoyuan/ui/messages';

import { WorkshopAccountSettingsDialog } from './WorkshopAccountSettingsDialog';
import { LoginAction } from './LoginAction';
import { messages } from './messages';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));
import { WorkshopBrowserAuthProvider } from './useWorkshopBrowserAuth';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const ui = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);

const settingsCopy = {
  account: accountSettingsMessages.en.account,
  autoSendErrorReports: errorReportingMessages.en.automaticallySend,
  connected: accountSettingsMessages.en.connected,
  diagnostics: diagnosticsMessages.en.diagnostics,
  language: accountSettingsMessages.en.language,
  reportContents: errorReportingMessages.en.reportContents,
  reportingUnavailable: errorReportingMessages.en.unavailable,
  retryLogout: accountSettingsMessages.en.retryLogout,
  sections: accountSettingsMessages.en.sections,
  settingNotSaved: errorReportingMessages.en.notSaved,
  signIn: translate(accountSettingsMessages, 'en', 'signIn', { provider: 'Discord' }),
  signOut: accountSettingsMessages.en.logout,
} as const;

const legalTitle = getDaoyuanWikiLegalDocument('en').title;

const PROFILE_NAME = '道友';

async function startLogin(): Promise<void> {
  await screen.findByRole('button', { name: settingsCopy.signIn });
  await act(async () => {
    fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(legalTitle, 'u') }));
    fireEvent.click(screen.getByRole('button', { name: settingsCopy.signIn }));
  });
}

async function openAccountError(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', {
      name: ui('viewFeedback', { label: settingsCopy.account, tone: ui('error') }),
    }));
  });
}

async function openDiagnostics(): Promise<HTMLElement> {
  fireEvent.click(screen.getByRole('button', { name: settingsCopy.diagnostics }));
  return screen.getByRole('switch', { name: settingsCopy.autoSendErrorReports });
}

type AuthPorts = NonNullable<BrowserAuthFacadeOptions['ports']>;

/** The longest wait before the facade first polls a sign-in attempt, after jitter. */
const FIRST_POLL_DELAY_MS = 500;

/** Every fixture's virtual clock; each test disposes the ones it made. */
const clocks: TestRunner[] = [];
type StoredState = Extract<
  Awaited<ReturnType<AuthPorts['dpopStorage']['read']>>,
  { kind: 'success' }
>['state'];

function createSettingsFixture(
  consumerPolicyId: ConsumerPolicyId,
  options: { reportingAvailable?: boolean; authenticated?: boolean; clearStorageFails?: boolean; startDisconnected?: boolean; expired?: boolean; inline?: boolean; nativeRecovery?: boolean; cookieRelay?: boolean; expiredAttempt?: boolean; navigationBlocked?: boolean; sections?: ComponentProps<typeof WorkshopAccountSettingsDialog>['sections'] } = {},
) {
  let authenticated = options.authenticated ?? false;
  let clearStorageFails = options.clearStorageFails ?? false;
  let now = Date.now();
  const clock = makeTestRunner();
  clocks.push(clock);
  const issuedAt = Math.floor(Date.now() / 1_000)
    - (options.expired ? DPOP_GRANT_TTL_SECONDS + 1 : 0);
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  let state: StoredState = {
    schemaVersion: 2,
    generation: '00000000-0000-4000-8000-000000000001',
    credential: {
      privateKey: {} as CryptoKey,
      publicJwk: { kty: 'EC', crv: 'P-256', x: 'x'.repeat(43), y: 'y'.repeat(43) },
      grant: [
        encode({ alg: 'HS256', typ: DPOP_GRANT_TYPE }),
        encode({
          schemaVersion: DPOP_GRANT_SCHEMA_VERSION,
          iss: 'daoyuan:preview',
          aud: DPOP_GRANT_AUDIENCE,
          sub: 'a'.repeat(64),
          iat: issuedAt,
          exp: issuedAt + DPOP_GRANT_TTL_SECONDS,
          legalVersion: DAOYUAN_WIKI_LEGAL_VERSION,
          consumerPolicyIds: [consumerPolicyId],
          cnf: { jkt: 'j'.repeat(43) },
        }),
        'fixture-signature',
      ].join('.'),
    },
  };
  const initialCredential = state.credential;
  if (!initialCredential) throw new Error('Expected a fixture credential');
  if (options.startDisconnected) state = { ...state, credential: null };
  const navigatedUrls: string[] = [];
  const recoveryPaths: string[] = [];
  const unexpected = () => { throw new Error('Unexpected login or resource operation'); };
  const subscribe = () => () => undefined;
  const ports: AuthPorts = {
    dpopStorage: {
      isSupported: () => true,
      read: async () => ({ kind: 'success', state }),
      writeCredential: async (generation, credential) => {
        if (generation !== state.generation) return { kind: 'superseded', state };
        state = { ...state, generation: '00000000-0000-4000-8000-000000000003', credential };
        return { kind: 'committed', state };
      },
      clear: async () => {
        if (clearStorageFails) return { kind: 'failure', reason: 'storage-unavailable' };
        state = { ...state, generation: '00000000-0000-4000-8000-000000000002', credential: null };
        return { kind: 'committed', state };
      },
    },
    dpop: {
      isSupported: () => true,
      createKey: async () => ({
        kind: 'success',
        value: { key: initialCredential, jkt: 'j'.repeat(43) },
      }),
      createProof: unexpected,
      request: unexpected,
    },
    http: {
      readSession: async () => ({
        kind: 'success',
        value: authenticated ? {
          authenticated: true,
          profile: { username: 'dao_user', displayName: PROFILE_NAME, avatarUrl: null },
          sessionKey: 's'.repeat(24),
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        } : { authenticated: false, reason: 'cookie-missing' },
      }),
      logout: async () => {
        authenticated = false;
        return { kind: 'success', value: undefined };
      },
      probeEmbedCookie: async () => options.cookieRelay ? { kind: 'success', value: 'available' } : ({
        kind: 'failure',
        failure: { kind: 'capability-unavailable', reason: 'cookie-roundtrip-missed' },
      }),
      bootstrapEmbedSession: unexpected,
      synchronizeEmbedFallback: unexpected,
      createExternalAttempt: async (returnTo) => {
        if (!options.cookieRelay) return unexpected();
        const query = new URLSearchParams({ surface: 'embed', mode: 'external', returnTo, attemptId: 'a'.repeat(32) });
        return { kind: 'success', value: {
          attemptId: 'a'.repeat(32), pollSecret: 'p'.repeat(43),
          expiresAt: new Date(Date.now() + (options.expiredAttempt ? -1_000 : 60_000)).toISOString(),
          startUrl: `${window.location.origin}/api/auth/discord/start?${query}`,
        } };
      },
      pollExternalAttempt: async () => {
        if (!options.cookieRelay) return unexpected();
        authenticated = true;
        return { kind: 'success', value: { status: 'succeeded' } };
      },
      createDpopAttempt: async (attempt) => ({
        kind: 'success',
        value: {
          attempt,
          pollSecret: 'p'.repeat(43),
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
          startUrl: `${window.location.origin}/api/auth/discord/start?mode=dpop&attemptId=${attempt.data.attemptId}`,
        },
      }),
      pollDpopAttempt: async (attempt) => ({
        kind: 'success',
        value: { status: 'succeeded', attempt, grant: initialCredential.grant },
      }),
      exchangeDpopToken: unexpected,
    },
    navigation: {
      currentOrigin: () => window.location.origin,
      currentReturnTo: () => '/workshop',
      prefersRedirect: () => false,
      createRequestId: () => 'r'.repeat(32),
      submitLoginForm: unexpected,
      submitAuthAttempt: (href) => { navigatedUrls.push(href); return !options.navigationBlocked; },
      popupSource: () => null,
      closePopup: unexpected,
      isPopupClosed: () => false,
      isPopupSource: () => false,
      storePendingRedirect: unexpected,
      readStoredRedirectResult: () => null,
      subscribeWindowMessages: subscribe,
      subscribeResultChannel: subscribe,
    },
    storageAccess: {
      query: async () => false,
      request: async (onResult) => {
        const result = { attempted: false, granted: false };
        onResult?.(result);
        return result;
      },
    },
    externalBrowser: {
      currentCapability: () => null,
      open: unexpected,
      openWorkshop: (path) => { recoveryPaths.push(path); return options.nativeRecovery ?? false; },
      subscribeCapability: subscribe,
      subscribeOpenFailure: () => () => undefined,
    },
    sessionBroadcast: { broadcast: () => undefined, subscribe },
    lifecycle: {
      isVisible: () => true,
      subscribeVisible: subscribe,
    },
    clock: { now: () => now },
  };
  const facade = createBrowserAuthFacade({ surface: 'workshop-top-level', ports, runner: clock.runner });
  const settings = (open: boolean) => (
    <LocaleProvider>
      <WorkshopBrowserAuthProvider createFacade={() => facade}>
        {options.inline
          ? <LoginAction returnTo="/workshop/authoring" />
          : <WorkshopAccountSettingsDialog reportingAvailable={options.reportingAvailable ?? true} open={open} onOpenChange={() => undefined} returnTo="/workshop" sections={options.sections} />}
      </WorkshopBrowserAuthProvider>
    </LocaleProvider>
  );
  const view = render(settings(true));
  if (options.startDisconnected) act(() => facade.setSurface('workshop-tavern-iframe'));
  return {
    facade,
    navigatedUrls,
    recoveryPaths,
    readStoredCredential: () => state.credential,
    allowStorageClear: () => { clearStorageFails = false; },
    signInElsewhere: () => { authenticated = true; },
    setOpen: (open: boolean) => view.rerender(settings(open)),
    expireAuthorization: () => { now += (DPOP_GRANT_TTL_SECONDS + 1) * 1_000; },
    /**
     * Ends the delay before the facade polls the sign-in attempt it started. The attempt's own
     * deadline sleeps too, a minute away, so this waits for a sleep no longer than a first poll.
     */
    endPollDelay: () => act(async () => {
      const pollDelay = await vi.waitFor(async () => {
        const wakeUp = await clock.nextWakeUp();
        if (wakeUp > FIRST_POLL_DELAY_MS) throw new Error('The facade is not waiting to poll yet');
        return wakeUp;
      });
      await clock.advance(pollDelay);
    }),
  };
}

describe('Workshop account settings consumer authorization', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.cookie = 'daoyuan.locale=; Path=/; Max-Age=0';
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    // Unmount first: the facade stops its flows before its clock goes away.
    cleanup();
    for (const clock of clocks.splice(0)) await clock.dispose();
  });

  describe('Cookie-capable native iframe', () => {
    function cookieRelayFixture() {
      return createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, {
        startDisconnected: true, cookieRelay: true,
      });
    }

    it('waits for the continuation click before leaving for Discord', async () => {
      const fixture = cookieRelayFixture();

      await startLogin();

      expect(await screen.findByRole('button', { name: t('workshopaccountsettingsdialog.continueDiscordSignIn') }))
        .toBeEnabled();
      expect(fixture.navigatedUrls).toEqual([]);
    });

    it('continues to the external Discord start through a same-origin GET', async () => {
      const fixture = cookieRelayFixture();
      await startLogin();

      fireEvent.click(await screen.findByRole('button', { name: t('workshopaccountsettingsdialog.continueDiscordSignIn') }));
      // The facade waits before it polls the attempt it started.
      await fixture.endPollDelay();

      await screen.findByText(PROFILE_NAME);
      expect(fixture.navigatedUrls).toHaveLength(1);
      const start = new URL(fixture.navigatedUrls[0]!);
      expect(start.origin).toBe(window.location.origin);
      expect(start.pathname).toBe('/api/auth/discord/start');
      expect(start.searchParams.get('mode')).toBe('external');
    });

    it('shows the relayed account without a popup confirmation', async () => {
      const fixture = cookieRelayFixture();
      await startLogin();

      fireEvent.click(await screen.findByRole('button', { name: t('workshopaccountsettingsdialog.continueDiscordSignIn') }));
      // The facade waits before it polls the attempt it started.
      await fixture.endPollDelay();

      expect(await screen.findByText(PROFILE_NAME)).toBeInTheDocument();
      expect(screen.getByText(settingsCopy.connected)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: settingsCopy.signOut })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: t('workshopaccountsettingsdialog.authorizationCompleteContinue') }))
        .not.toBeInTheDocument();
    });

    it('holds a Cookie session instead of a stored DPoP credential', async () => {
      const fixture = cookieRelayFixture();
      await startLogin();

      fireEvent.click(await screen.findByRole('button', { name: t('workshopaccountsettingsdialog.continueDiscordSignIn') }));
      // The facade waits before it polls the attempt it started.
      await fixture.endPollDelay();

      await screen.findByText(PROFILE_NAME);
      expect(fixture.facade.getSnapshot().status).toBe('authenticated');
      expect(fixture.readStoredCredential()).toBeNull();
    });
  });

  it('clears a failed login notice when a session arrives without another login result', async () => {
    const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, {
      startDisconnected: true, cookieRelay: true, expiredAttempt: true,
    });
    await startLogin();
    expect(await screen.findByRole('alert')).toHaveTextContent(getAuthMessage('attemptExpired'));

    fixture.signInElsewhere();
    await act(async () => { await fixture.facade.loadSession({ force: true }); });

    expect(await screen.findByText(PROFILE_NAME)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  describe('blocked Settings login', () => {
    async function failBlockedLogin() {
      const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, {
        startDisconnected: true, navigationBlocked: true,
      });
      await startLogin();
      const continuation = await screen.findByRole('button', { name: t('workshopaccountsettingsdialog.continueDiscordSignIn') });
      await act(async () => { fireEvent.click(continuation); });
      return fixture;
    }

    it('reports the blocked popup', async () => {
      await failBlockedLogin();

      expect(await screen.findByRole('alert')).toHaveTextContent(getAuthMessage('popupBlocked'));
    });

    it('offers a browser continuation that opens Workshop natively', async () => {
      const fixture = await failBlockedLogin();
      await screen.findByText(getAuthMessage('popupBlocked'));

      await openAccountError();
      const recovery = screen.getByRole('link', { name: t('workshoploginaction.continueUsingWorkshopInTheBrowser') });
      expect(recovery).toHaveAttribute('href', '/workshop');
      expect(recovery).toHaveAttribute('target', '_blank');
      expect(recovery).toHaveAttribute('rel', 'noopener noreferrer');
      fireEvent.click(recovery);
      expect(fixture.recoveryPaths).toEqual(['/workshop']);
    });
  });

  describe('Cookie-free login', () => {
    it.each([false, true])('stores a DPoP credential without a Cookie session (inline: %s)', async (inline) => {
      const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, {
        startDisconnected: true, inline,
      });
      await startLogin();

      fireEvent.click(await screen.findByRole('button', { name: t('workshopaccountsettingsdialog.continueDiscordSignIn') }));
      // The facade waits before it polls the attempt it started.
      await fixture.endPollDelay();

      await waitFor(() => expect(screen.queryByRole('button', { name: settingsCopy.signIn })).not.toBeInTheDocument());
      expect(fixture.navigatedUrls).toHaveLength(1);
      expect(fixture.readStoredCredential()).not.toBeNull();
      expect(fixture.facade.getSnapshot().status).toBe('unauthenticated');
      expect(fixture.facade.getSnapshot().session).toBeUndefined();
    });

    it('shows one connected account in the dialog', async () => {
      const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { startDisconnected: true });
      await startLogin();

      fireEvent.click(await screen.findByRole('button', { name: t('workshopaccountsettingsdialog.continueDiscordSignIn') }));
      // The facade waits before it polls the attempt it started.
      await fixture.endPollDelay();

      expect(await screen.findByText(settingsCopy.connected)).toBeInTheDocument();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: settingsCopy.signOut })).toHaveLength(1);
    });

    it('points the inline surface to the browser for a full session', async () => {
      const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { startDisconnected: true, inline: true });
      await startLogin();

      fireEvent.click(await screen.findByRole('button', { name: t('workshopaccountsettingsdialog.continueDiscordSignIn') }));
      // The facade waits before it polls the attempt it started.
      await fixture.endPollDelay();

      await waitFor(() => expect(screen.getByRole('status'))
        .toHaveTextContent(t('workshoploginaction.discordIsConnectedContinueAuthenticationInYourBrowserTo')));
      expect(screen.getByRole('link', { name: t('workshoploginaction.continueUsingWorkshopInTheBrowser') }))
        .toHaveAttribute('href', '/workshop/authoring');
    });
  });

  describe('restored inline authorization', () => {
    it('presents the stored authorization as a browser continuation', async () => {
      const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { inline: true });

      expect(await screen.findByRole('status'))
        .toHaveTextContent(t('workshoploginaction.discordIsConnectedContinueAuthenticationInYourBrowserTo'));
      expect(screen.queryByRole('button', { name: settingsCopy.signIn })).not.toBeInTheDocument();
      const recovery = screen.getByRole('link', { name: t('workshoploginaction.continueUsingWorkshopInTheBrowser') });
      expect(recovery).toHaveAttribute('href', '/workshop/authoring');
      expect(recovery).toHaveAttribute('target', '_blank');
      expect(recovery).toHaveAttribute('rel', 'noopener noreferrer');
      expect(fixture.facade.getSnapshot().session).toBeUndefined();
    });

    it.each([false, true])('opens full-session recovery natively, or else through the link (native: %s)', async (nativeRecovery) => {
      const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, {
        inline: true, nativeRecovery,
      });
      const recovery = await screen.findByRole('link', { name: t('workshoploginaction.continueUsingWorkshopInTheBrowser') });
      act(() => fixture.facade.setSurface('workshop-tavern-iframe'));

      // fireEvent.click returns false when the native opener cancels the link's navigation.
      expect(fireEvent.click(recovery)).toBe(!nativeRecovery);
      expect(fixture.recoveryPaths).toEqual(['/workshop/authoring']);
    });
  });

  describe('stored authorization without a profile', () => {
    it('restores one connected account without profile details', async () => {
      const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID);

      await screen.findByText(settingsCopy.connected);
      expect(screen.queryByRole('button', { name: settingsCopy.signIn })).not.toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: settingsCopy.signOut })).toHaveLength(1);
      expect(screen.queryByRole('img')).not.toBeInTheDocument();
      expect(screen.queryByText(PROFILE_NAME)).not.toBeInTheDocument();
      expect(fixture.facade.getSnapshot().session).toBeUndefined();
    });

    it('removes the persistent authorization on sign-out', async () => {
      const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID);
      await screen.findByText(settingsCopy.connected);

      fireEvent.click(screen.getByRole('button', { name: settingsCopy.signOut }));

      await waitFor(() => expect(fixture.readStoredCredential()).toBeNull());
      expect(fixture.facade.getSnapshot().consumerAuthorizations).toEqual([]);
      expect(screen.queryByText(settingsCopy.connected)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: settingsCopy.signIn })).toBeInTheDocument();
    });
  });

  describe('failed credential clear', () => {
    async function failSignOut() {
      const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, {
        clearStorageFails: true,
      });
      await screen.findByText(settingsCopy.connected);
      fireEvent.click(screen.getByRole('button', { name: settingsCopy.signOut }));
      await screen.findByRole('alert');
      return fixture;
    }

    it('keeps the credential and warns that the user may still be signed in', async () => {
      const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, {
        clearStorageFails: true,
      });
      const storedCredential = fixture.readStoredCredential();
      await screen.findByText(settingsCopy.connected);

      fireEvent.click(screen.getByRole('button', { name: settingsCopy.signOut }));

      expect(await screen.findByRole('alert')).toHaveTextContent(getAuthMessage('logoutStorageUnavailable'));
      expect(fixture.readStoredCredential()).toBe(storedCredential);
      expect(screen.queryByText(settingsCopy.connected)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: settingsCopy.signIn })).toBeInTheDocument();
    });

    it('retries removing the remaining credential', async () => {
      const fixture = await failSignOut();
      await openAccountError();
      fixture.allowStorageClear();

      await act(async () => { fireEvent.click(screen.getByRole('button', { name: settingsCopy.retryLogout })); });

      await waitFor(() => expect(fixture.readStoredCredential()).toBeNull());
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: settingsCopy.retryLogout })).not.toBeInTheDocument();
    });
  });

  it('does not present another consumer policy as Workshop download authorization', async () => {
    createSettingsFixture(WIKI_APPLAUSE_CONSUMER_POLICY_ID);

    await screen.findByRole('button', { name: settingsCopy.signIn });
    expect(screen.queryByText(settingsCopy.connected)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: settingsCopy.signOut })).not.toBeInTheDocument();
  });

  it.each([true, false])('offers re-login for expired authorization (expired on mount: %s)', async (expired) => {
    const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { expired });
    if (!expired) {
      await screen.findByText(settingsCopy.connected);
      fixture.setOpen(false);
      fixture.expireAuthorization();
      fixture.setOpen(true);
    }

    expect(await screen.findByRole('button', { name: settingsCopy.signIn })).toBeInTheDocument();
    expect(screen.queryByText(settingsCopy.connected)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: settingsCopy.signOut })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(legalTitle, 'u') }));
    expect(screen.getByRole('button', { name: settingsCopy.signIn })).toBeEnabled();
  });

  describe('Cookie session', () => {
    it('shows the full account identity', async () => {
      createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { authenticated: true });

      expect(await screen.findByText(PROFILE_NAME)).toBeInTheDocument();
      expect(screen.getByText(settingsCopy.connected)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: settingsCopy.signIn })).not.toBeInTheDocument();
    });

    it('signs out of both the session and the stored credential', async () => {
      const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { authenticated: true });
      await screen.findByText(PROFILE_NAME);

      fireEvent.click(screen.getByRole('button', { name: settingsCopy.signOut }));

      await screen.findByRole('button', { name: settingsCopy.signIn });
      expect(fixture.facade.getSnapshot().session).toBeUndefined();
      expect(fixture.readStoredCredential()).toBeNull();
    });
  });

  describe('language section', () => {
    it('opens on request', async () => {
      createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { startDisconnected: true });
      await screen.findByRole('button', { name: settingsCopy.signIn });
      expect(screen.queryByRole('combobox', { name: settingsCopy.language })).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: settingsCopy.language }));

      expect(screen.getByRole('heading', { name: settingsCopy.language })).toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: settingsCopy.language })).toHaveValue('en');
    });

    // Wording is the behaviour: the dialog re-renders in the chosen locale.
    async function switchToChinese() {
      createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { startDisconnected: true });
      await screen.findByRole('button', { name: settingsCopy.signIn });
      fireEvent.click(screen.getByRole('button', { name: settingsCopy.language }));
      await act(async () => {
        fireEvent.change(screen.getByRole('combobox', { name: settingsCopy.language }), { target: { value: 'zh' } });
      });
    }

    it('switches to Chinese and keeps the language section selected', async () => {
      await switchToChinese();

      expect(screen.getByRole('dialog', { name: '设置' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: '语言' })).toHaveAttribute('aria-current', 'page');
      expect(screen.getByRole('combobox', { name: '语言' })).toHaveValue('zh');
    });

    it('presents the legal consent in Chinese after switching', async () => {
      await switchToChinese();

      fireEvent.click(screen.getByRole('button', { name: '账户' }));

      const zhTitle = getDaoyuanWikiLegalDocument('zh').title;
      expect(screen.getByRole('checkbox', { name: new RegExp(`我已阅读并同意\\s*《${zhTitle}》`, 'u') })).not.toBeChecked();
      expect(screen.getByRole('link', { name: `《${zhTitle}》` })).toHaveAttribute('href', '/legal/disclaimer');
    });
  });

  it('lists app-owned sections after diagnostics and opens their content', async () => {
    createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, {
      startDisconnected: true,
      sections: [{
        id: 'app-section',
        label: 'Migration',
        eyebrow: 'SillyTavern',
        title: 'Workshop installations',
        content: <p>Installation tools</p>,
      }],
    });

    await screen.findByRole('button', { name: settingsCopy.signIn });
    // Reading order is the requirement here.
    const navigation = screen.getByRole('navigation', { name: settingsCopy.sections });
    expect(within(navigation).getAllByRole('button').map((button) => button.textContent))
      .toEqual([settingsCopy.account, settingsCopy.language, settingsCopy.diagnostics, 'Migration']);
    fireEvent.click(screen.getByRole('button', { name: 'Migration' }));
    expect(screen.getByRole('heading', { name: 'Workshop installations' })).toBeInTheDocument();
    expect(screen.getByText('Installation tools')).toBeInTheDocument();
  });

  describe('error reporting', () => {
    it('starts off and describes what reports contain', async () => {
      createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { startDisconnected: true });
      await screen.findByRole('button', { name: settingsCopy.signIn });

      const control = await openDiagnostics();

      expect(control).toHaveAttribute('aria-checked', 'false');
      expect(control).toHaveAccessibleDescription(expect.stringContaining(settingsCopy.reportContents));
    });

    it('keeps a signed-out user’s choice across sections', async () => {
      createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { startDisconnected: true });
      await screen.findByRole('button', { name: settingsCopy.signIn });
      fireEvent.click(await openDiagnostics());

      fireEvent.click(screen.getByRole('button', { name: settingsCopy.account }));
      const reopened = await openDiagnostics();

      expect(reopened).toHaveAttribute('aria-checked', 'true');
      fireEvent.click(reopened);
      expect(reopened).toHaveAttribute('aria-checked', 'false');
    });

    it('keeps reporting off and explains a storage failure', async () => {
      createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { startDisconnected: true });
      await screen.findByRole('button', { name: settingsCopy.signIn });
      const control = await openDiagnostics();
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('storage blocked');
      });

      fireEvent.click(control);

      expect(control).toHaveAttribute('aria-checked', 'false');
      expect(screen.getByRole('alert')).toHaveTextContent(settingsCopy.settingNotSaved);
    });

    it('lets users turn off a saved choice even when reporting is unavailable', async () => {
      expect(writeErrorReportingPreference(true)).toBe(true);
      createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { startDisconnected: true, reportingAvailable: false });
      await screen.findByRole('button', { name: settingsCopy.signIn });
      const control = await openDiagnostics();

      expect(control).toHaveAttribute('aria-checked', 'true');
      expect(control).toBeEnabled();
      fireEvent.click(control);
      expect(control).toHaveAttribute('aria-checked', 'false');
      expect(control).toBeDisabled();
    });

    it('explains when error reporting is unavailable in this deployment', async () => {
      createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { authenticated: true, reportingAvailable: false });
      await screen.findByText(PROFILE_NAME);

      const control = await openDiagnostics();

      expect(control).toBeDisabled();
      expect(screen.getByRole('status')).toHaveTextContent(settingsCopy.reportingUnavailable);
    });
  });
});
