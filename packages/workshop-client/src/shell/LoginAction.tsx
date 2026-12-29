'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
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
  hasConsumerAuthorization,
} from '@daoyuan/auth/contracts';
import { LegalConsent } from '@daoyuan/ui/legal-consent';
import { useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';

import { workshopAuthFailureDetails } from './auth-failure-reporting';
import { FailureDetails } from './FailureDetails';
import {
  normalizeWorkshopReturnTo,
  useWorkshopBrowserAuth,
} from './useWorkshopBrowserAuth';

export type LoginActionProps = Readonly<{
  children?: ReactNode;
  returnTo: string;
  /** The page around the action holds work that leaving for Discord would lose. */
  preserveDocument?: boolean;
  /** Access gates already refresh on every change of session. */
  refreshOnLogin?: boolean;
  secondaryAction?: ReactNode;
} & Pick<ComponentProps<typeof Button>, 'size' | 'variant'>>;

/** How a sign-in ended without a session: a failure, or the user's own cancellation without one. */
type LoginEnd = Readonly<{ presentation: AuthTerminalPresentation; failure?: AuthAdapterFailure }>;

/** The copyable facts of a failed sign-in, when it holds more than its message. */
export function AuthFailureDetails({ failure }: Readonly<{ failure: AuthAdapterFailure }>) {
  const details = workshopAuthFailureDetails(failure);
  return details === null ? null : <FailureDetails {...details} />;
}

/** Continues in top-level Workshop, through the native host when it can open it. */
export function WorkshopBrowserContinuationLink({ returnTo }: Readonly<{ returnTo: string }>) {
  const translateCopy = useTranslations(messages);
  const { facade } = useWorkshopBrowserAuth();
  const safeReturnTo = normalizeWorkshopReturnTo(returnTo);
  return (
    <a
      href={safeReturnTo}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(event) => {
        if (facade.openTopLevelWorkshop(safeReturnTo)) event.preventDefault();
      }}
    >
      {translateCopy("workshoploginaction.continueUsingWorkshopInTheBrowser")}</a>
  );
}

export function LoginAction({
  children,
  returnTo,
  preserveDocument,
  refreshOnLogin = true,
  secondaryAction,
  size,
  variant,
}: LoginActionProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  children ??= translateCopy("workshoploginaction.signInWithDiscord");
  const router = useRouter();
  const { facade, snapshot } = useWorkshopBrowserAuth();
  const [ended, setEnded] = useState<LoginEnd>();
  const [legalAccepted, setLegalAccepted] = useState(false);
  const safeReturnTo = normalizeWorkshopReturnTo(returnTo);
  const pending = isBrowserAuthLoginPending(snapshot.flow);
  const consumerConnected = !snapshot.session && hasConsumerAuthorization(
    snapshot.consumerAuthorizations,
    WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  );
  const loginGeneration = useRef<number | undefined>(undefined);

  useEffect(() => facade.subscribeLoginResults((result) => {
    if (result.kind === 'failure' || result.kind === 'user-cancelled') {
      setEnded(result);
      return;
    }
    setEnded(undefined);
    if (result.kind === 'redirected') return;
    setLegalAccepted(false);
    if (refreshOnLogin && result.kind === 'authenticated') router.refresh();
  }), [facade, refreshOnLogin, router]);

  const cancelOwnLogin = useCallback(() => {
    if (loginGeneration.current === facade.getSnapshot().flow.generation) {
      facade.cancelLogin();
    }
    loginGeneration.current = undefined;
  }, [facade]);
  useEffect(() => cancelOwnLogin, [cancelOwnLogin, safeReturnTo]);

  const login = ['prompt', {
    returnTo: safeReturnTo,
    consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
    preserveDocument,
  }] as const satisfies Parameters<typeof facade.startLogin>;

  return (
    <div className="c-workshop-login-action">
      {consumerConnected ? (
        <p role="status">{translateCopy("workshoploginaction.discordIsConnectedContinueAuthenticationInYourBrowserTo")}</p>
      ) : null}
      {!consumerConnected && !pending && !snapshot.flow.continuation ? (
        <LegalConsent
          checked={legalAccepted}
          document={getDaoyuanWikiLegalDocument(locale)}
          version={DAOYUAN_WIKI_LEGAL_VERSION}
          onCheckedChange={(accepted) => {
            setLegalAccepted(accepted);
            if (!accepted) {
              cancelOwnLogin();
              return;
            }
            facade.prepareLogin(...login);
            loginGeneration.current = facade.getSnapshot().flow.generation;
          }}
        />
      ) : null}
      {!consumerConnected || pending || secondaryAction ? (
        <div className="c-workshop-login-action__buttons">
          {pending ? null : secondaryAction}
          {!consumerConnected ? <Button
            aria-busy={(pending && !snapshot.flow.continuation) || undefined}
            disabled={!snapshot.flow.continuation && (pending || !legalAccepted)}
            size={size}
            type="button"
            variant={variant}
            onClick={() => {
              if (snapshot.flow.continuation) {
                facade.continueLogin();
                return;
              }
              if (pending || !legalAccepted) return;
              setEnded(undefined);
              setLegalAccepted(false);
              facade.startLogin(...login);
              loginGeneration.current = facade.getSnapshot().flow.generation;
            }}
          >
            {snapshot.flow.continuation === 'authorize' ? translateCopy("workshopaccountsettingsdialog.continueDiscordSignIn")
              : snapshot.flow.continuation === 'confirm-session' ? translateCopy("workshopaccountsettingsdialog.authorizationCompleteContinue")
                : pending ? translateCopy("workshoploginaction.connectingToDiscord") : children}
          </Button> : null}
          {pending ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                facade.cancelLogin();
                loginGeneration.current = undefined;
                setLegalAccepted(false);
                setEnded(undefined);
              }}
            >
              {translateCopy("workshoploginaction.cancelSignIn")}</Button>
          ) : null}
        </div>
      ) : null}
      {snapshot.flow.noticeKey ? <p role="status">{getAuthMessage(snapshot.flow.noticeKey, locale)}</p> : null}
      {ended ? (
        <p className="c-settings-account__error" role="alert">
          {getAuthMessage(ended.presentation.messageKey, locale)}
        </p>
      ) : null}
      {ended?.failure ? <AuthFailureDetails failure={ended.failure} /> : null}
      {consumerConnected || ended?.presentation.actions.includes('open-top-level-workshop') ? (
        <WorkshopBrowserContinuationLink returnTo={safeReturnTo} />
      ) : null}
    </div>
  );
}
