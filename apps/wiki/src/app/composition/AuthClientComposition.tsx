'use client';

import { DialogContent, DialogTitle } from '@daoyuan/ui/dialog';
import { AccountSettingsDialog } from '@daoyuan/ui/account-settings-dialog';
import { useCallback, useEffect, useLayoutEffect, type ReactNode, } from 'react';
import { usePathname } from 'next/navigation';
import {
  AuthProvider, useAuth, type AuthDialogsRenderProps, type AuthNotice, } from '@/modules/auth/client';
import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import {
  AuthPromptDialog, type AuthDialogPrimitives, } from '@/modules/auth/ui';
import {
  APPLAUSE_AUTH_REQUIRED_EVENT, APPLAUSE_SURFACE_DISMISS_EVENT, ApplauseCoreBoundary, useApplauseQuota, useApplauseStore, type ApplauseAuthRequiredDetail, type ApplauseAuthorizationBinding, } from '@/modules/catalog/applause/client';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import { Dialog } from '@daoyuan/ui/dialog';
import { useToast } from '@/shared/ui';

const AUTH_DIALOG_PRIMITIVES = {
  Dialog,
  DialogContent,
  DialogTitle,
} satisfies AuthDialogPrimitives;

function ApplauseAuthRequiredBridge() {
  const { expireSession } = useAuth();

  useEffect(() => {
    const onAuthRequired = (event: Event) => {
      const detail = (event as CustomEvent<ApplauseAuthRequiredDetail>).detail;
      if (detail?.reason === 'expired') {
        expireSession(WIKI_APPLAUSE_CONSUMER_POLICY_ID);
      }
    };
    document.addEventListener(APPLAUSE_AUTH_REQUIRED_EVENT, onAuthRequired);
    return () => document.removeEventListener(APPLAUSE_AUTH_REQUIRED_EVENT, onAuthRequired);
  }, [expireSession]);

  return null;
}

function ApplauseSessionBridge() {
  const {
    consumerAuthorizations,
    fetchConsumer,
    session,
  } = useAuth();
  const store = useApplauseStore();
  const sessionKey = session?.sessionKey;
  const consumerAuthorizationId = consumerAuthorizations.find(
    (authorization) => (
      authorization.consumerPolicyId === WIKI_APPLAUSE_CONSUMER_POLICY_ID
    ),
  )?.authorizationId;
  const fetchApplauseConsumer = useCallback<ApplauseAuthorizationBinding['fetch']>(
    (input, init) => fetchConsumer(
      WIKI_APPLAUSE_CONSUMER_POLICY_ID,
      input,
      init,
    ),
    [fetchConsumer],
  );

  useLayoutEffect(() => {
    if (sessionKey) {
      store.bindAuthSession(sessionKey);
      return;
    }
    if (consumerAuthorizationId) {
      store.bindAuthorization({
        authorizationId: consumerAuthorizationId,
        fetch: fetchApplauseConsumer,
        persistence: 'memory-only',
      });
      return;
    }
    store.bindAuthorization();
  }, [
    consumerAuthorizationId,
    fetchApplauseConsumer,
    sessionKey,
    store,
  ]);

  return null;
}

function ApplauseSettingsQuota({ enabled }: { enabled: boolean }) {
  const store = useApplauseStore();
  const quota = useApplauseQuota();

  useEffect(() => {
    if (enabled) void store.ensureQuota();
  }, [enabled, store]);

  return (
    <div className="c-settings-account__quota">
      <div>
        <span>赞数</span>
        <strong>{quota.state === 'unknown' ? '…' : quota.remaining}</strong>
      </div>
      <p>每天 0 点（北京时间）刷新</p>
    </div>
  );
}

function CatalogAuthDialogs({ isEmbed, settings, prompt }: AuthDialogsRenderProps) {
  return (
    <>
      {!isEmbed && settings ? (
        <ApplauseCoreBoundary
          enabled={settings.open}
          publishedVersionKeys={PUBLISHED_VERSION_KEYS}
        >
          <AccountSettingsDialog
            open={settings.open}
            onOpenChange={settings.onOpenChange}
            providerLabel="Discord"
            loading={settings.status === 'loading' || settings.status === 'unknown'}
            account={settings.session ? {
              identityKey: settings.session.sessionKey,
              avatarUrl: settings.session.profile.avatarUrl,
              avatarAlt: `${settings.session.profile.displayName} 的 Discord 头像`,
              displayName: settings.session.profile.displayName,
              secondaryLabel: `@${settings.session.profile.username}`,
            } : undefined}
            error={settings.error}
            onLogin={settings.onLogin}
            onLogout={settings.onLogout}
            accountSupplement={(
              <ApplauseSettingsQuota
                enabled={settings.open && settings.status === 'authenticated' && Boolean(settings.session)}
              />
            )}
            disconnectedDescription="登录 Discord 后即可点赞。每日点赞额度会与账户绑定，每天自动刷新。"
            privacyDescription="道渊 WIKI 只使用 Discord 的基础资料确认你的账户。"
          />
        </ApplauseCoreBoundary>
      ) : null}
      <AuthPromptDialog
        primitives={AUTH_DIALOG_PRIMITIVES}
        {...prompt}
        title={prompt.state.reason === 'expired' ? '登录已过期' : '登录后点赞'}
      />
    </>
  );
}

export function AuthClientComposition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { showToast } = useToast();
  const isEmbed = pathname.startsWith('/embed/');

  const notify = useCallback((notice: AuthNotice) => {
    showToast(notice);
  }, [showToast]);

  const dismissApplauseSurface = useCallback(() => {
    document.dispatchEvent(new Event(APPLAUSE_SURFACE_DISMISS_EVENT));
  }, []);

  return (
    <AuthProvider
      isEmbed={isEmbed}
      notify={notify}
      onPromptDismiss={dismissApplauseSurface}
      Dialogs={CatalogAuthDialogs}
    >
      <ApplauseSessionBridge />
      <ApplauseAuthRequiredBridge />
      {children}
    </AuthProvider>
  );
}
