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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WORKSHOP_ERROR_REPORTING_STORAGE_KEY } from '@/platform/observability/client/error-reporting-preference';
import { WorkshopAccountSettingsDialog } from './WorkshopAccountSettingsDialog';
import { WorkshopBrowserAuthProvider } from './useWorkshopBrowserAuth';

type AuthPorts = NonNullable<BrowserAuthFacadeOptions['ports']>;
type StoredState = Extract<
  Awaited<ReturnType<AuthPorts['dpopStorage']['read']>>,
  { kind: 'success' }
>['state'];

function createSettingsFixture(
  consumerPolicyId: ConsumerPolicyId,
  authenticated = false,
  clearStorageFails = false,
) {
  const issuedAt = Math.floor(Date.now() / 1_000);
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
  const unexpected = () => { throw new Error('Unexpected login or resource operation'); };
  const subscribe = () => () => undefined;
  const ports: AuthPorts = {
    dpopStorage: {
      isSupported: () => true,
      read: async () => ({ kind: 'success', state }),
      writeCredential: unexpected,
      clear: async () => {
        if (clearStorageFails) return { kind: 'failure', reason: 'storage-unavailable' };
        state = { ...state, generation: '00000000-0000-4000-8000-000000000002', credential: null };
        return { kind: 'committed', state };
      },
    },
    dpop: {
      isSupported: () => true,
      createKey: unexpected,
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
      probeEmbedCookie: unexpected,
      bootstrapEmbedSession: unexpected,
      synchronizeEmbedFallback: unexpected,
      createExternalAttempt: unexpected,
      pollExternalAttempt: unexpected,
      createDpopAttempt: unexpected,
      pollDpopAttempt: unexpected,
      exchangeDpopToken: unexpected,
    },
    navigation: {
      currentOrigin: () => window.location.origin,
      currentReturnTo: () => '/workshop',
      prefersRedirect: () => false,
      createRequestId: unexpected,
      submitLoginForm: unexpected,
      popupSource: () => null,
      closePopup: unexpected,
      isPopupClosed: () => false,
      isPopupSource: () => false,
      storePendingRedirect: unexpected,
      readStoredRedirectResult: () => null,
      subscribeWindowMessages: subscribe,
      subscribeResultChannel: subscribe,
    },
    storageAccess: { query: async () => false, request: unexpected },
    externalBrowser: {
      currentCapability: () => null,
      open: unexpected,
      openWorkshop: unexpected,
      subscribeCapability: subscribe,
    },
    sessionBroadcast: { broadcast: () => undefined, subscribe },
    lifecycle: {
      isEmbeddedContext: () => false,
      isVisible: () => true,
      subscribeVisible: subscribe,
    },
    clock: {
      now: Date.now,
      setTimeout: (callback, delay) => setTimeout(callback, delay),
      clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
      delay: unexpected,
    },
  };
  const facade = createBrowserAuthFacade({ surface: 'workshop-top-level', ports });
  render(
    <WorkshopBrowserAuthProvider createFacade={() => facade}>
      <WorkshopAccountSettingsDialog open onOpenChange={() => undefined} returnTo="/workshop" />
    </WorkshopBrowserAuthProvider>,
  );
  return {
    facade,
    readStoredCredential: () => state.credential,
    allowStorageClear: () => { clearStorageFails = false; },
  };
}

describe('Workshop account settings consumer authorization', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED', 'true');
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://public@sentry.example/42');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('shows limited download authorization and removes the persistent credential through logout', async () => {
    const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID);

    await screen.findByText(/已授权 Workshop 下载/);
    expect(screen.getByRole('status')).toHaveTextContent('已授权 Workshop 下载');
    expect(screen.getByText(/仅用于下载并应用/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '使用 Discord 登录' })).toBeInTheDocument();
    expect(screen.queryByText('已连接')).not.toBeInTheDocument();
    expect(fixture.facade.getSnapshot().session).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: '退出授权' }));

    await waitFor(() => expect(fixture.readStoredCredential()).toBeNull());
    expect(fixture.facade.getSnapshot().consumerAuthorizations).toEqual([]);
    expect(screen.queryByRole('button', { name: '退出授权' })).not.toBeInTheDocument();
    expect(screen.queryByText(/已授权 Workshop 下载/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '使用 Discord 登录' })).toBeInTheDocument();
  });

  it('shows a failed storage clear and lets the user retry removing the remaining credential', async () => {
    const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, false, true);
    const storedCredential = fixture.readStoredCredential();
    await screen.findByText(/已授权 Workshop 下载/);

    fireEvent.click(screen.getByRole('button', { name: '退出授权' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/无法安全保存登录凭据/);
    expect(fixture.readStoredCredential()).toBe(storedCredential);
    expect(screen.queryByText(/已授权 Workshop 下载/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '使用 Discord 登录' })).toBeInTheDocument();

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '查看账户错误' })); });
    fixture.allowStorageClear();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '重试退出授权' })); });

    await waitFor(() => expect(fixture.readStoredCredential()).toBeNull());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '重试退出授权' })).not.toBeInTheDocument();
  });

  it('does not present another consumer policy as Workshop download authorization', async () => {
    createSettingsFixture(WIKI_APPLAUSE_CONSUMER_POLICY_ID);

    await screen.findByRole('button', { name: '使用 Discord 登录' });
    expect(screen.queryByText(/已授权 Workshop 下载/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '退出授权' })).not.toBeInTheDocument();
  });

  it('preserves the full account identity and logout path when a Cookie session exists', async () => {
    const fixture = createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, true);

    expect(await screen.findByText('道友')).toBeInTheDocument();
    expect(screen.getByText('已连接')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '退出授权' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '退出登录' }));

    await screen.findByRole('button', { name: '使用 Discord 登录' });
    expect(fixture.facade.getSnapshot().session).toBeUndefined();
    expect(fixture.readStoredCredential()).toBeNull();
  });

  it('shows the consent choice to signed-out users and saves only after a successful read-back', async () => {
    createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID);

    await screen.findByRole('button', { name: '使用 Discord 登录' });
    act(() => { fireEvent.click(screen.getByRole('button', { name: '错误报告' })); });
    const control = screen.getByRole('switch', { name: '自动发送错误报告' });
    expect(control).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/可能包含你在酒馆中的角色、世界书或正则规则等私人内容/)).toBeInTheDocument();

    act(() => { fireEvent.click(control); });
    expect(control).toHaveAttribute('aria-checked', 'true');
    expect(window.localStorage.getItem(WORKSHOP_ERROR_REPORTING_STORAGE_KEY)).toBe(
      JSON.stringify({ schemaVersion: 1, data: { enabled: true } }),
    );
    act(() => { fireEvent.click(control); });
    expect(control).toHaveAttribute('aria-checked', 'false');
  });

  it('keeps reporting off and explains a storage failure', async () => {
    createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID);
    await screen.findByRole('button', { name: '使用 Discord 登录' });
    act(() => { fireEvent.click(screen.getByRole('button', { name: '错误报告' })); });
    const control = screen.getByRole('switch', { name: '自动发送错误报告' });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });

    act(() => { fireEvent.click(control); });

    expect(control).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByRole('alert')).toHaveTextContent(/无法保存你的选择/);
    expect(screen.getByRole('alert')).toHaveTextContent(/暂停发送错误报告/);
  });

  it.each([
    { enabled: 'false', dsn: 'https://public@sentry.example/42' },
    { enabled: 'true', dsn: 'invalid' },
  ])('explains when error reporting is unavailable in this deployment ($enabled, $dsn)', async ({ enabled, dsn }) => {
    vi.stubEnv('NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED', enabled);
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', dsn);
    createSettingsFixture(WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID, true);

    await screen.findByText('道友');
    act(() => { fireEvent.click(screen.getByRole('button', { name: '错误报告' })); });

    expect(screen.getByRole('switch', { name: '自动发送错误报告' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(/当前无法发送错误报告/);
  });
});
