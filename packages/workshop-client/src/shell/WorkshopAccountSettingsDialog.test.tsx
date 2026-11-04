/** @vitest-environment jsdom */

import {
  createBrowserAuthFacade,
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
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { LocaleProvider } from '@daoyuan/i18n/react';

import { WorkshopAccountSettingsDialog } from './WorkshopAccountSettingsDialog';
import { LoginAction } from './LoginAction';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => undefined }) }));
import { WorkshopBrowserAuthProvider } from './useWorkshopBrowserAuth';

type AuthPorts = NonNullable<BrowserAuthFacadeOptions['ports']>;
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
          profile: { username: 'dao_user', displayName: '道友', avatarUrl: null },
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
    clock: {
      now: () => now,
      setTimeout: (callback, delay) => setTimeout(callback, delay),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
      delay: async () => undefined,
    },
  };
  const facade = createBrowserAuthFacade({ surface: 'workshop-top-level', ports });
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
  };
}

describe('Workshop account settings consumer authorization', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.cookie = 'daoyuan.locale=; Path=/; Max-Age=0';
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('connects a Cookie-capable native iframe through a GET continuation without a popup confirmation', async () => {
    const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, {
      startDisconnected: true, cookieRelay: true,
    });
    await screen.findByRole('button', { name: "Sign in with Discord" });
    fireEvent.click(screen.getByRole('checkbox', { name: /I have read and agree to/u }));
    fireEvent.click(screen.getByRole('button', { name: "Sign in with Discord" }));
    const continuation = await screen.findByRole('button', { name: "Continue Discord sign-in" });
    expect(fixture.navigatedUrls).toEqual([]);
    fireEvent.click(continuation);

    expect(await screen.findByText('道友')).toBeInTheDocument();
    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Sign out" })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Authorization complete; continue" })).not.toBeInTheDocument();
    expect(fixture.navigatedUrls).toHaveLength(1);
    const start = new URL(fixture.navigatedUrls[0]!);
    expect(start.origin).toBe(window.location.origin);
    expect(start.pathname).toBe('/api/auth/discord/start');
    expect(start.searchParams.get('mode')).toBe('external');
    expect(fixture.facade.getSnapshot().status).toBe('authenticated');
    expect(fixture.readStoredCredential()).toBeNull();
  });

  it('clears a failed login notice when a session arrives without another login result', async () => {
    const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, {
      startDisconnected: true, cookieRelay: true, expiredAttempt: true,
    });
    await screen.findByRole('button', { name: "Sign in with Discord" });
    fireEvent.click(screen.getByRole('checkbox', { name: /I have read and agree to/u }));
    fireEvent.click(screen.getByRole('button', { name: "Sign in with Discord" }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/expired/i);

    fixture.signInElsewhere();
    await act(async () => { await fixture.facade.loadSession({ force: true }); });

    expect(await screen.findByText('道友')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('offers the browser continuation a Settings login failure requests', async () => {
    const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, {
      startDisconnected: true, navigationBlocked: true,
    });
    await screen.findByRole('button', { name: "Sign in with Discord" });
    fireEvent.click(screen.getByRole('checkbox', { name: /I have read and agree to/u }));
    fireEvent.click(screen.getByRole('button', { name: "Sign in with Discord" }));
    fireEvent.click(await screen.findByRole('button', { name: "Continue Discord sign-in" }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/popup was blocked/);

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'View Account error' })); });
    const recovery = screen.getByRole('link', { name: "Continue using Workshop in the browser" });
    expect(recovery).toHaveAttribute('href', '/workshop');
    expect(recovery).toHaveAttribute('target', '_blank');
    expect(recovery).toHaveAttribute('rel', 'noopener noreferrer');
    fireEvent.click(recovery);
    expect(fixture.recoveryPaths).toEqual(['/workshop']);
  });

  it.each([false, true])('connects through the same Cookie-free login and shared state (inline: %s)', async (inline) => {
    const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, {
      startDisconnected: true, inline,
    });

    await screen.findByRole('button', { name: "Sign in with Discord" });
    fireEvent.click(screen.getByRole('checkbox', { name: /I have read and agree to/u }));
    fireEvent.click(screen.getByRole('button', { name: "Sign in with Discord" }));
    fireEvent.click(await screen.findByRole('button', { name: "Continue Discord sign-in" }));

    if (inline) {
      await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Continue in your browser'));
      expect(screen.getByRole('link', { name: "Continue using Workshop in the browser" }))
        .toHaveAttribute('href', '/workshop/authoring');
    } else {
      expect(await screen.findByText("Connected")).toBeInTheDocument();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: "Sign out" })).toHaveLength(1);
    }
    expect(screen.queryByRole('button', { name: "Sign in with Discord" })).not.toBeInTheDocument();
    expect(fixture.navigatedUrls).toHaveLength(1);
    expect(fixture.readStoredCredential()).not.toBeNull();
    expect(fixture.facade.getSnapshot().status).toBe('unauthenticated');
    expect(fixture.facade.getSnapshot().session).toBeUndefined();
  });

  it.each([false, true])('restores inline connection and offers full-session recovery (native: %s)', async (nativeRecovery) => {
    const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, {
      inline: true, nativeRecovery,
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Continue in your browser');
    expect(screen.queryByRole('button', { name: "Sign in with Discord" })).not.toBeInTheDocument();
    const recovery = screen.getByRole('link', { name: "Continue using Workshop in the browser" });
    expect(recovery).toHaveAttribute('href', '/workshop/authoring');
    expect(recovery).toHaveAttribute('target', '_blank');
    expect(recovery).toHaveAttribute('rel', 'noopener noreferrer');
    act(() => fixture.facade.setSurface('workshop-tavern-iframe'));
    expect(fireEvent.click(recovery)).toBe(!nativeRecovery);
    expect(fixture.recoveryPaths).toEqual(['/workshop/authoring']);
    expect(fixture.facade.getSnapshot().session).toBeUndefined();
  });

  it('restores one connected account without a profile and removes its persistent authorization on logout', async () => {
    const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID);

    await screen.findByText("Connected");
    expect(screen.queryByRole('button', { name: "Sign in with Discord" })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: "Sign out" })).toHaveLength(1);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByText('道友')).not.toBeInTheDocument();
    expect(fixture.facade.getSnapshot().session).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: "Sign out" }));

    await waitFor(() => expect(fixture.readStoredCredential()).toBeNull());
    expect(fixture.facade.getSnapshot().consumerAuthorizations).toEqual([]);
    expect(screen.queryByRole('button', { name: "Sign out" })).not.toBeInTheDocument();
    expect(screen.queryByText("Connected")).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Sign in with Discord" })).toBeInTheDocument();
  });

  it('shows a failed storage clear and lets the user retry removing the remaining credential', async () => {
    const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, {
      clearStorageFails: true,
    });
    const storedCredential = fixture.readStoredCredential();
    await screen.findByText("Connected");

    fireEvent.click(screen.getByRole('button', { name: "Sign out" }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/sign-in may still be active/);
    expect(fixture.readStoredCredential()).toBe(storedCredential);
    expect(screen.queryByText("Connected")).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Sign in with Discord" })).toBeInTheDocument();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'View Account error' })); });
    fixture.allowStorageClear();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: "Retry signing out" })); });

    await waitFor(() => expect(fixture.readStoredCredential()).toBeNull());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Retry signing out" })).not.toBeInTheDocument();
  });

  it('does not present another consumer policy as Workshop download authorization', async () => {
    createSettingsFixture(WIKI_APPLAUSE_CONSUMER_POLICY_ID);

    await screen.findByRole('button', { name: "Sign in with Discord" });
    expect(screen.queryByText("Connected")).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Sign out" })).not.toBeInTheDocument();
  });

  it.each([true, false])('offers re-login for expired authorization (expired on mount: %s)', async (expired) => {
    const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { expired });
    if (!expired) {
      await screen.findByText("Connected");
      fixture.setOpen(false);
      fixture.expireAuthorization();
      fixture.setOpen(true);
    }

    expect(await screen.findByRole('button', { name: "Sign in with Discord" })).toBeInTheDocument();
    expect(screen.queryByText("Connected")).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Sign out" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /I have read and agree to/u }));
    expect(screen.getByRole('button', { name: "Sign in with Discord" })).toBeEnabled();
    expect(fixture.facade.getSnapshot().session).toBeUndefined();
  });

  it('preserves the full account identity and logout path when a Cookie session exists', async () => {
    const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { authenticated: true });

    expect(await screen.findByText('道友')).toBeInTheDocument();
    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Sign in with Discord" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Sign out" }));

    await screen.findByRole('button', { name: "Sign in with Discord" });
    expect(fixture.facade.getSnapshot().session).toBeUndefined();
    expect(fixture.readStoredCredential()).toBeNull();
  });

  it('switches language from its own settings section and preserves the selected section', async () => {
    createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { startDisconnected: true });

    await screen.findByRole('button', { name: 'Sign in with Discord' });
    expect(screen.queryByRole('combobox', { name: 'Language' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Language' }));
    expect(screen.getByRole('heading', { name: 'Language' })).toBeInTheDocument();
    await act(async () => {
      fireEvent.change(screen.getByRole('combobox', { name: 'Display language' }), { target: { value: 'zh' } });
    });

    expect(screen.getByRole('dialog', { name: '设置' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '语言' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('combobox', { name: '显示语言' })).toHaveValue('zh');
    fireEvent.click(screen.getByRole('button', { name: '账户' }));
    expect(screen.getByRole('checkbox', { name: /我已阅读并同意\s*《协议与声明》/u })).not.toBeChecked();
    expect(screen.getByRole('link', { name: '《协议与声明》' })).toHaveAttribute('href', '/legal/disclaimer');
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

    await screen.findByRole('button', { name: 'Sign in with Discord' });
    const navigation = screen.getByRole('navigation', { name: 'Settings sections' });
    expect([...navigation.querySelectorAll('button')].map((button) => button.textContent))
      .toEqual(['Account', 'Language', 'Diagnostics', 'Migration']);
    fireEvent.click(screen.getByRole('button', { name: 'Migration' }));
    expect(screen.getByRole('heading', { name: 'Workshop installations' })).toBeInTheDocument();
    expect(screen.getByText('Installation tools')).toBeInTheDocument();
  });

  it('lets a signed-out user save and revisit their reporting choice', async () => {
    createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { startDisconnected: true });

    await screen.findByRole('button', { name: "Sign in with Discord" });
    fireEvent.click(screen.getByRole('button', { name: "Diagnostics" }));
    const control = screen.getByRole('switch', { name: "Automatically send diagnostics" });
    expect(control).toHaveAttribute('aria-checked', 'false');
    expect(control).toHaveAccessibleDescription(/stack traces.*Tavern versions.*private content/);

    fireEvent.click(control);
    expect(control).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: "Account" }));
    fireEvent.click(screen.getByRole('button', { name: "Diagnostics" }));
    const reopened = screen.getByRole('switch', { name: "Automatically send diagnostics" });
    expect(reopened).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(reopened);
    expect(reopened).toHaveAttribute('aria-checked', 'false');
  });

  it('keeps reporting off and explains a storage failure', async () => {
    createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { startDisconnected: true });
    await screen.findByRole('button', { name: "Sign in with Discord" });
    fireEvent.click(screen.getByRole('button', { name: "Diagnostics" }));
    const control = screen.getByRole('switch', { name: "Automatically send diagnostics" });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });

    fireEvent.click(control);

    expect(control).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('alert')).toHaveTextContent(/Setting could not be saved/);
  });

  it('lets users turn off a saved choice even when reporting is unavailable', async () => {
    expect(writeErrorReportingPreference(true)).toBe(true);
    createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { startDisconnected: true, reportingAvailable: false });
    await screen.findByRole('button', { name: "Sign in with Discord" });
    fireEvent.click(screen.getByRole('button', { name: "Diagnostics" }));
    const control = screen.getByRole('switch', { name: "Automatically send diagnostics" });

    expect(control).toHaveAttribute('aria-checked', 'true');
    expect(control).toBeEnabled();
    fireEvent.click(control);
    expect(control).toHaveAttribute('aria-checked', 'false');
    expect(control).toBeDisabled();
  });

  it('explains when error reporting is unavailable in this deployment', async () => {
    createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, { authenticated: true, reportingAvailable: false });

    await screen.findByText('道友');
    fireEvent.click(screen.getByRole('button', { name: "Diagnostics" }));

    expect(screen.getByRole('switch', { name: "Automatically send diagnostics" })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(/Reporting is unavailable/i);
  });
});
