'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/ui/messages';


import { getAuthMessage, isBrowserAuthLoginPending, type AuthMessageKey } from '@daoyuan/auth/browser';
import {
  getDiscordLoginDisclosure,
  getDaoyuanWikiLegalDocument,
  DAOYUAN_WIKI_LEGAL_VERSION,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import {
  AccountPrivacyDisclosure,
  AccountSettingsDialog,
  SettingsToggleRow,
  type AccountSettingsDialogProps,
} from '@daoyuan/ui/account-settings-dialog';
import { Button } from '@daoyuan/ui/button';
import { LanguageSelect } from '@daoyuan/ui/language-select';
import { FeedbackStatus } from '@daoyuan/ui/feedback';
import { ShieldAlert } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

import { readWorkshopBrowserSentryDsn } from '@/platform/observability';
import {
  readWorkshopErrorReportingPreference,
  subscribeWorkshopErrorReportingPreference,
  writeWorkshopErrorReportingPreference,
} from '@/platform/observability/client/error-reporting-preference';
import { loadWorkshopBrowserObservability } from '@/platform/observability/client/loader';

import { WORKSHOP_MODAL_CHROME_CLASSES } from './WorkshopOverlay';
import {
  normalizeWorkshopReturnTo,
  useWorkshopBrowserAuth,
} from './useWorkshopBrowserAuth';

export type WorkshopAccountSettingsDialogProps = Readonly<{
  open: boolean;
  onOpenChange(open: boolean): void;
  returnTo: string;
  consumerPolicyId?: ConsumerPolicyId;
  initialErrorKey?: AuthMessageKey;
  onConsumerAuthorized?(): void;
  onCloseAutoFocus?: AccountSettingsDialogProps['onCloseAutoFocus'];
}>;

function WorkshopErrorReportingSettings() {
  const translateCopy = useTranslations(messages);
  const titleId = useId();
  const privacyId = useId();
  const scopeId = useId();
  const [preference, setPreference] = useState(() => ({
    enabled: false,
    storageAvailable: true,
  }));
  const reportingAvailable = readWorkshopBrowserSentryDsn(
    process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED,
    process.env.NEXT_PUBLIC_SENTRY_DSN,
  ) !== null;

  useEffect(() => {
    const refresh = () => setPreference(readWorkshopErrorReportingPreference());
    refresh();
    return subscribeWorkshopErrorReportingPreference(refresh);
  }, []);

  return (
    <div aria-labelledby={titleId}>
      <div className="c-settings-dialog__section-heading">
        <div className="c-settings-dialog__section-title">
          <p className="c-settings-dialog__eyebrow">{translateCopy("workshoperrorreportingsettings.privacyPreferences")}</p>
          <div className="c-settings-dialog__section-title-row">
            <h2 id={titleId}>{translateCopy("workshoperrorreportingsettings.diagnostics")}</h2>
          </div>
        </div>
      </div>
      <div className="c-settings-account c-settings-account--disconnected">
        <p>
          {translateCopy("workshoperrorreportingsettings.whenEnabledYourBrowserAutomaticallySendsDiagnosticsToDaoyuan")}</p>
        <SettingsToggleRow
          label={translateCopy("workshoperrorreportingsettings.automaticallySendDiagnostics")}
          description={translateCopy("workshoperrorreportingsettings.offByDefaultTurningThisOffStopsNewDiagnostics")}
          aria-describedby={`${privacyId} ${scopeId}`}
          checked={preference.enabled}
          disabled={!reportingAvailable && !preference.enabled}
          onCheckedChange={(enabled) => {
            if (writeWorkshopErrorReportingPreference(enabled) && enabled) {
              loadWorkshopBrowserObservability(
                process.env.NEXT_PUBLIC_DAOYUAN_WORKSHOP_SENTRY_ENABLED,
                process.env.NEXT_PUBLIC_SENTRY_DSN,
              );
            }
            setPreference(readWorkshopErrorReportingPreference());
          }}
        />
        <AccountPrivacyDisclosure id={privacyId}>
          {translateCopy("workshoperrorreportingsettings.diagnosticsIncludeErrorDetailsLocationsAndRuntimeWarningsThey")}</AccountPrivacyDisclosure>
        <p id={scopeId}>
          {translateCopy("workshoperrorreportingsettings.thisChoiceIsSavedInThisBrowserCheckIt")}</p>
        {!reportingAvailable ? (
          <FeedbackStatus
            label={translateCopy("workshoperrorreportingsettings.diagnostics")}
            tone="info"
            summary={translateCopy("workshoperrorreportingsettings.diagnosticReportingIsUnavailable")}
            message={translateCopy("workshoperrorreportingsettings.diagnosticsCannotBeSentRightNowYouCanContinue")}
          />
        ) : null}
        {!preference.storageAvailable ? (
          <FeedbackStatus
            label={translateCopy("workshoperrorreportingsettings.diagnostics")}
            tone="error"
            summary={translateCopy("workshoperrorreportingsettings.settingNotSavedReportingStoppedOnThisPage")}
            message={translateCopy("workshoperrorreportingsettings.theSettingCouldNotBeSavedThisPageHas")}
          />
        ) : null}
      </div>
    </div>
  );
}

export function WorkshopAccountSettingsDialog({
  open,
  onOpenChange,
  returnTo,
  consumerPolicyId,
  initialErrorKey,
  onConsumerAuthorized,
  onCloseAutoFocus,
}: WorkshopAccountSettingsDialogProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const { facade, snapshot } = useWorkshopBrowserAuth();
  const [error, setError] = useState<AuthMessageKey | undefined>(initialErrorKey);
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
          setError(result.presentation.messageKey);
          return;
        case 'user-cancelled':
          setError(result.presentation.messageKey);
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
    let active = true;
    if (!open) {
      return () => {
        active = false;
      };
    }
    consumerCompleted.current = false;
    void facade.requireConsumer(loginPolicyId).then((result) => {
      if (!active) return;
      if (result.kind === 'authorized') {
        completeConsumer();
        return;
      }
      if (result.kind === 'failure') {
        setError(result.presentation.messageKey);
      }
    });
    return () => {
      active = false;
    };
  }, [
    completeConsumer,
    facade,
    loginPolicyId,
    open,
  ]);

  useEffect(() => cancelOwnLogin, [cancelOwnLogin, consumerPolicyId, open, safeReturnTo]);

  async function logout(): Promise<void> {
    setLogoutPending(true);
    setError(undefined);
    const result = await facade.logout();
    setLogoutFailed(result.kind === 'failure');
    if (result.kind === 'failure') {
      setError(result.presentation.messageKey);
    }
    setLogoutPending(false);
  }

  const session = snapshot.session;
  const hasDownloadAuthorization = snapshot.consumerAuthorizations.some(
    (authorization) => authorization.consumerPolicyId === WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  );

  return (
    <AccountSettingsDialog
      sections={[{ id: 'language', label: translateCopy('language'), icon: null, content: <LanguageSelect /> }, {
        id: 'error-reporting',
        label: translateCopy("workshoperrorreportingsettings.diagnostics"),
        icon: <ShieldAlert aria-hidden="true" />,
        content: <WorkshopErrorReportingSettings />,
      }]}
      classNames={WORKSHOP_MODAL_CHROME_CLASSES}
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
      privacyDescription={translateCopy("workshopaccountsettingsdialog.whenYouPublishAWorkYourDiscordNameAnd", { value1: String(getDiscordLoginDisclosure(locale)) })}
      error={error ? getAuthMessage(error, locale) : undefined}
      errorAction={logoutFailed && !session && !hasDownloadAuthorization ? (
        <Button type="button" variant="outline" disabled={logoutPending} onClick={() => { void logout(); }}>
          {translateCopy("workshopaccountsettingsdialog.retrySignOut")}</Button>
      ) : undefined}
      notice={snapshot.flow.noticeKey ? getAuthMessage(snapshot.flow.noticeKey, locale) : undefined}
      loginPending={isBrowserAuthLoginPending(snapshot.flow)}
      loginContinuation={snapshot.flow.continuation ? {
        label: snapshot.flow.continuation === 'authorize'
          ? translateCopy("workshopaccountsettingsdialog.continueDiscordSignIn")
          : translateCopy("workshopaccountsettingsdialog.authorizationCompleteContinue"),
        onContinue: () => facade.continueLogin(),
      } : undefined}
      logoutPending={logoutPending}
      logoutLabel={logoutFailed ? translateCopy("workshopaccountsettingsdialog.retrySignOut") : undefined}
      onLogin={() => {
        setError(undefined);
        setLogoutFailed(false);
        facade.startLogin(consumerPolicyId ? 'prompt' : 'settings', {
          returnTo: safeReturnTo,
          consumerPolicyId: loginPolicyId,
        });
        loginGeneration.current = facade.getSnapshot().flow.generation;
      }}
      onLogout={() => {
        void logout();
      }}
    />
  );
}
