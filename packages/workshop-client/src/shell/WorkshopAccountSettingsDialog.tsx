'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import {
  getAuthMessage,
  isBrowserAuthLoginPending,
  type AuthAdapterFailure,
  type AuthTerminalPresentation,
} from '@daoyuan/auth/browser';
import {
  getDaoyuanWikiLegalDocument,
  DAOYUAN_WIKI_LEGAL_VERSION,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  type ConsumerPolicyId,
  hasConsumerAuthorization,
} from '@daoyuan/auth/contracts';
import {
  AccountSettingsDialog,
  type AccountSettingsDialogProps,
} from '@daoyuan/ui/account-settings-dialog';
import { useErrorReportingSettingsSection } from '@daoyuan/ui/error-reporting-settings';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';

import { AuthFailureDetails, WorkshopBrowserContinuationLink } from './LoginAction';
import {
  normalizeWorkshopReturnTo,
  useWorkshopBrowserAuth,
} from './useWorkshopBrowserAuth';

/** An Auth result that ended without the session it was asked for. */
export type AccountError = Readonly<{
  presentation: AuthTerminalPresentation;
  /** Absent when the user cancelled. */
  failure?: AuthAdapterFailure;
}>;

export type WorkshopAccountSettingsDialogProps = Readonly<{
  open: boolean;
  reportingAvailable: boolean;
  onOpenChange(open: boolean): void;
  returnTo: string;
  consumerPolicyId?: ConsumerPolicyId;
  initialError?: AccountError;
  onConsumerAuthorized?(): void;
  onCloseAutoFocus?: AccountSettingsDialogProps['onCloseAutoFocus'];
  /** App-owned sections, after the diagnostics section. */
  sections?: AccountSettingsDialogProps['sections'];
}>;

export function WorkshopAccountSettingsDialog({
  open,
  reportingAvailable,
  onOpenChange,
  returnTo,
  consumerPolicyId,
  initialError,
  onConsumerAuthorized,
  onCloseAutoFocus,
  sections,
}: WorkshopAccountSettingsDialogProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const { facade, snapshot } = useWorkshopBrowserAuth();
  const [error, setError] = useState<AccountError | undefined>(initialError);
  const [logoutPending, setLogoutPending] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);
  const safeReturnTo = normalizeWorkshopReturnTo(returnTo);
  const loginPolicyId = consumerPolicyId ?? WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID;
  const consumerCompleted = useRef(false);
  const completeConsumer = useCallback(() => {
    if (!consumerPolicyId || consumerCompleted.current) return;
    consumerCompleted.current = true;
    onConsumerAuthorized?.();
  }, [consumerPolicyId, onConsumerAuthorized]);
  const loginGeneration = useRef<number | undefined>(undefined);
  const cancelOwnLogin = useCallback(() => {
    if (loginGeneration.current === facade.getSnapshot().flow.generation) {
      facade.cancelLogin();
    }
    loginGeneration.current = undefined;
  }, [facade]);

  useEffect(() => {
    return facade.subscribeLoginResults((result) => {
      switch (result.kind) {
        case 'authenticated':
          setError(undefined);
          setLogoutFailed(false);
          completeConsumer();
          return;
        case 'authorized':
          if (result.authorization.consumerPolicyId !== loginPolicyId) return;
          setError(undefined);
          setLogoutFailed(false);
          completeConsumer();
          return;
        case 'failure':
        case 'user-cancelled':
          setError(result);
          return;
        case 'redirected':
          return;
      }
    });
  }, [
    completeConsumer,
    facade,
    loginPolicyId,
  ]);

  useEffect(() => {
    if (!open) return;
    consumerCompleted.current = false;
    const consumer = fork(Effect.gen(function* () {
      const result = yield* portStep(() => facade.requireConsumer(loginPolicyId));
      if (result.kind === 'authorized') {
        completeConsumer();
        return;
      }
      if (result.kind === 'failure') setError(result);
    }));
    return () => {
      consumer.interruptUnsafe();
    };
  }, [
    completeConsumer,
    facade,
    loginPolicyId,
    open,
  ]);

  useEffect(() => cancelOwnLogin, [cancelOwnLogin, consumerPolicyId, open, safeReturnTo]);

  // A session established outside this dialog's login supersedes its old error.
  const sessionKey = snapshot.session?.sessionKey;
  const shownSessionKey = useRef(sessionKey);
  useEffect(() => {
    if (sessionKey === shownSessionKey.current) return;
    shownSessionKey.current = sessionKey;
    if (sessionKey !== undefined) setError(undefined);
  }, [sessionKey]);

  function logout(): void {
    fork(Effect.gen(function* () {
      setLogoutPending(true);
      setError(undefined);
      const result = yield* portStep(() => facade.logout());
      setLogoutFailed(result.kind === 'failure');
      if (result.kind === 'failure') setError(result);
    }).pipe(Effect.ensuring(Effect.sync(() => { setLogoutPending(false); }))));
  }

  const login = [consumerPolicyId ? 'prompt' : 'settings', {
    returnTo: safeReturnTo,
    consumerPolicyId: loginPolicyId,
    // The dialog opens over whatever the page holds: a configuration, a
    // preview, or the download that asked for this sign-in.
    preserveDocument: true,
  }] as const satisfies Parameters<typeof facade.startLogin>;
  const errorReportingSection = useErrorReportingSettingsSection(reportingAvailable);
  const session = snapshot.session;
  const hasDownloadAuthorization = hasConsumerAuthorization(
    snapshot.consumerAuthorizations,
    WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  );

  return (
    <AccountSettingsDialog
      sections={[errorReportingSection, ...(sections ?? [])]}
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) cancelOwnLogin();
        onOpenChange(nextOpen);
      }}
      onCloseAutoFocus={onCloseAutoFocus}
      providerLabel="Discord"
      loading={snapshot.status === 'unknown' || snapshot.status === 'loading'}
      legalDocument={getDaoyuanWikiLegalDocument(locale)}
      legalVersion={DAOYUAN_WIKI_LEGAL_VERSION}
      account={session ? {
        identityKey: session.sessionKey,
        avatarUrl: session.profile.avatarUrl,
        avatarAlt: translateCopy("workshopaccountsettingsdialog.discordAvatarFor", { value1: String(session.profile.displayName) }),
        displayName: session.profile.displayName,
        secondaryLabel: `@${session.profile.username}`,
      } : undefined}
      connected={hasDownloadAuthorization}
      disconnectedDescription={consumerPolicyId
        ? translateCopy("workshopaccountsettingsdialog.signInWithDiscordAgainToDownloadAndApply")
        : translateCopy("workshopaccountsettingsdialog.signInWithDiscordToDownloadAndApplyWorkshop")}
      privacyDescription={translateCopy("workshopaccountsettingsdialog.whenYouPublishAWorkYourDiscordNameAnd")}
      error={error ? getAuthMessage(error.presentation.messageKey, locale) : undefined}
      errorAction={error ? <>
        {error.presentation.actions.includes('open-top-level-workshop')
          ? <WorkshopBrowserContinuationLink returnTo={safeReturnTo} />
          : null}
        {error.failure ? <AuthFailureDetails failure={error.failure} /> : null}
      </> : undefined}
      notice={snapshot.flow.noticeKey ? getAuthMessage(snapshot.flow.noticeKey, locale) : undefined}
      loginPending={isBrowserAuthLoginPending(snapshot.flow)}
      loginContinuation={snapshot.flow.continuation ? {
        label: snapshot.flow.continuation === 'authorize'
          ? translateCopy("workshopaccountsettingsdialog.continueDiscordSignIn")
          : translateCopy("workshopaccountsettingsdialog.authorizationCompleteContinue"),
        onContinue: () => facade.continueLogin(),
      } : undefined}
      logoutPending={logoutPending}
      logoutFailed={logoutFailed}
      onLegalAcceptedChange={(accepted) => {
        if (!accepted) {
          cancelOwnLogin();
          return;
        }
        facade.prepareLogin(...login);
        loginGeneration.current = facade.getSnapshot().flow.generation;
      }}
      onLogin={() => {
        setError(undefined);
        setLogoutFailed(false);
        facade.startLogin(...login);
        loginGeneration.current = facade.getSnapshot().flow.generation;
      }}
      onLogout={logout}
    />
  );
}
