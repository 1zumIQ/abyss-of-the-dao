'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import {
  AuthProvider,
  useAuth,
  type AuthDialogsRenderProps,
  type AuthNotice,
} from '@/modules/auth/client';
import type { AuthSessionResponse } from '@/modules/auth/contracts';
import {
  AuthPromptDialog,
  SettingsDialog,
  type AuthDialogPrimitives,
} from '@/modules/auth/ui';
import {
  APPLAUSE_AUTH_REQUIRED_EVENT,
  APPLAUSE_SURFACE_DISMISS_EVENT,
  ApplauseCoreBoundary,
  useApplauseQuota,
  useApplauseStore,
  type ApplauseAuthRequiredDetail,
} from '@/modules/catalog/applause/client';
import { PUBLISHED_VERSION_KEYS } from '@/modules/catalog/versioning';
import { useToast } from '@/components/ToastProvider';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/ui/dialog';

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
      if (detail?.reason === 'expired') expireSession();
    };
    document.addEventListener(APPLAUSE_AUTH_REQUIRED_EVENT, onAuthRequired);
    return () => document.removeEventListener(APPLAUSE_AUTH_REQUIRED_EVENT, onAuthRequired);
  }, [expireSession]);

  return null;
}

function ApplauseSessionBridge() {
  const { session } = useAuth();
  const store = useApplauseStore();

  useLayoutEffect(() => {
    store.bindAuthSession(session?.sessionKey);
  }, [session?.sessionKey, store]);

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
          <SettingsDialog
            primitives={AUTH_DIALOG_PRIMITIVES}
            {...settings}
            accountSupplement={(
              <ApplauseSettingsQuota
                enabled={settings.open && settings.status === 'authenticated' && Boolean(settings.session)}
              />
            )}
            disconnectedDescription="登录 Discord 后即可点赞。每日点赞额度会与账户绑定，每天自动刷新。"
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
  const applauseStore = useApplauseStore();
  const { showToast } = useToast();
  const isEmbed = pathname.startsWith('/embed/');

  const notify = useCallback((notice: AuthNotice) => {
    showToast(notice);
  }, [showToast]);

  const bindApplauseSession = useCallback((
    session: Extract<AuthSessionResponse, { authenticated: true }> | undefined,
  ) => {
    applauseStore.bindAuthSession(session?.sessionKey);
  }, [applauseStore]);

  const dismissApplauseSurface = useCallback(() => {
    document.dispatchEvent(new Event(APPLAUSE_SURFACE_DISMISS_EVENT));
  }, []);

  return (
    <AuthProvider
      isEmbed={isEmbed}
      notify={notify}
      onPromptDismiss={dismissApplauseSurface}
      onSessionChange={bindApplauseSession}
      Dialogs={CatalogAuthDialogs}
    >
      <ApplauseSessionBridge />
      <ApplauseAuthRequiredBridge />
      {children}
    </AuthProvider>
  );
}
