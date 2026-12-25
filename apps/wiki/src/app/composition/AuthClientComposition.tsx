'use client';

import { publicPathname } from '@daoyuan/i18n/routing';

import { useTranslations } from '@daoyuan/i18n/react';
import { chromeMessages } from './chrome-messages';

import * as Effect from 'effect/Effect';
import dynamic from 'next/dynamic';
import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import {
  AuthProvider,
  useAuth,
  type AuthDialogsRenderProps,
  type AuthNotice,
} from '@daoyuan/auth/wiki/client';
import {
  WIKI_APPLAUSE_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import {
  APPLAUSE_AUTH_REQUIRED_EVENT,
  APPLAUSE_SURFACE_DISMISS_EVENT,
  type ApplauseAuthRequiredDetail,
} from '@daoyuan/applause/client/auth-events';
import { useApplauseStore } from '@daoyuan/applause/client/provider';
import { ApplauseAuthorizationProvider } from '@daoyuan/applause/client/ui-dependencies';
import type { ApplauseAuthorizationBinding } from '@daoyuan/applause/client/store-contract';
import { lazyPart } from '@daoyuan/ui/lazy-part';
import { useToast } from '@daoyuan/ui/toast';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { timerSleep } from '@daoyuan/effect-kit/timers';
import { reportWikiAuthFailure } from './auth-failure-reporting';
import type AuthPromptDialogComponent from './AuthPromptDialog';
import { WikiNotificationProvider } from './WikiNotificationProvider';

const CatalogAccountSettingsDialog = dynamic(() => (
  import('./CatalogAccountSettingsDialog').then((module) => (
    module.CatalogAccountSettingsDialog
  ))
));

/** Without its chunk the prompt cannot show, so the sign-in that opened it ends as dismissed. */
function UnavailableAuthPrompt({ state, onOpenChange }: ComponentProps<typeof AuthPromptDialogComponent>) {
  useEffect(() => {
    if (state.open) onOpenChange(false);
  }, [state.open, onOpenChange]);
  return null;
}

const AuthPromptDialog = lazyPart(() => import('./AuthPromptDialog'), UnavailableAuthPrompt);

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

function ApplauseAuthorizationBridge({ children }: { children: ReactNode }) {
  return (
    <ApplauseAuthorizationProvider value={useAuth()}>
      {children}
    </ApplauseAuthorizationProvider>
  );
}

/** Whether a dialog that loads on its first open is mounted; it stays mounted afterwards. */
function useDialogMounted(open: boolean): boolean {
  const [activated, setActivated] = useState(false);

  // Recorded in the task after the open, off the click's frame.
  useScopedEffect(() => {
    if (!open) return undefined;
    return timerSleep(0).pipe(Effect.andThen(Effect.sync(() => setActivated(true))));
  }, [open]);

  return open || activated;
}

function CatalogAuthDialogs({ isEmbed, settings, prompt }: AuthDialogsRenderProps) {
  const t = useTranslations(chromeMessages);
  const settingsMounted = useDialogMounted(settings?.open ?? false);
  const promptMounted = useDialogMounted(prompt.state.open);

  return (
    <>
      {!isEmbed && settings && settingsMounted ? (
        <CatalogAccountSettingsDialog settings={settings} />
      ) : null}
      {promptMounted ? (
        <Suspense fallback={null}>
          <AuthPromptDialog
            {...prompt}
            title={prompt.state.reason === 'expired' ? t('expiredLogin')
              : prompt.consumerPolicyId === WIKI_APPLAUSE_CONSUMER_POLICY_ID ? t('signInToApplaud')
                : t('signInToViewNotifications')}
          />
        </Suspense>
      ) : null}
    </>
  );
}

export function AuthClientComposition({ children }: { children: ReactNode }) {
  const pathname = publicPathname(usePathname() ?? '');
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
      reportFailure={reportWikiAuthFailure}
      notify={notify}
      onPromptDismiss={dismissApplauseSurface}
      Dialogs={CatalogAuthDialogs}
    >
      <ApplauseSessionBridge />
      <ApplauseAuthRequiredBridge />
      <ApplauseAuthorizationBridge>
        <WikiNotificationProvider isEmbed={isEmbed}>{children}</WikiNotificationProvider>
      </ApplauseAuthorizationBridge>
    </AuthProvider>
  );
}
