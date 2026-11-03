'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { messages } from './messages';


import {
  getAuthMessage,
  isBrowserAuthLoginPending,
  type AuthTerminalPresentation,
  type BrowserAuthLoginResult,
} from '@daoyuan/auth/browser';
import {
  getDaoyuanWikiLegalDocument,
  DAOYUAN_WIKI_LEGAL_VERSION,
  WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
} from '@daoyuan/auth/contracts';
import { LegalConsent } from '@daoyuan/ui/legal-consent';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';

import {
  normalizeWorkshopReturnTo,
  useWorkshopBrowserAuth,
} from './useWorkshopBrowserAuth';

export type LoginActionProps = Readonly<{
  children?: ReactNode;
  returnTo: string;
  secondaryAction?: ReactNode;
} & Pick<ComponentProps<typeof Button>, 'size' | 'variant'>>;

function presentationFor(
  result: BrowserAuthLoginResult,
): AuthTerminalPresentation | undefined {
  return result.kind === 'failure' || result.kind === 'user-cancelled'
    ? result.presentation
    : undefined;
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
  secondaryAction,
  size,
  variant,
}: LoginActionProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  children ??= translateCopy("workshoploginaction.signInWithDiscord");
  const router = useRouter();
  const { facade, snapshot } = useWorkshopBrowserAuth();
  const [presentation, setPresentation] = useState<AuthTerminalPresentation>();
  const [legalAccepted, setLegalAccepted] = useState(false);
  const safeReturnTo = normalizeWorkshopReturnTo(returnTo);
  const pending = isBrowserAuthLoginPending(snapshot.flow);
  const consumerConnected = !snapshot.session && snapshot.consumerAuthorizations.some(
    (authorization) => authorization.consumerPolicyId === WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
  );
  const loginGeneration = useRef<number | undefined>(undefined);

  useEffect(() => facade.subscribeLoginResults((result) => {
    if (result.kind === 'authorized') {
      setPresentation(undefined);
      setLegalAccepted(false);
      return;
    }
    if (result.kind === 'authenticated') {
      setPresentation(undefined);
      setLegalAccepted(false);
      router.refresh();
      return;
    }
    setPresentation(presentationFor(result));
  }), [facade, router]);

  useEffect(() => () => {
    if (loginGeneration.current === facade.getSnapshot().flow.generation) {
      facade.cancelLogin();
    }
    loginGeneration.current = undefined;
  }, [facade, safeReturnTo]);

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
          onCheckedChange={setLegalAccepted}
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
              setPresentation(undefined);
              setLegalAccepted(false);
              facade.startLogin('prompt', {
                returnTo: safeReturnTo,
                consumerPolicyId: WORKSHOP_ARTIFACT_DOWNLOAD_CONSUMER_POLICY_ID,
              });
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
                setPresentation(undefined);
              }}
            >
              {translateCopy("workshoploginaction.cancelSignIn")}</Button>
          ) : null}
        </div>
      ) : null}
      {snapshot.flow.noticeKey ? <p role="status">{getAuthMessage(snapshot.flow.noticeKey, locale)}</p> : null}
      {presentation ? (
        <p className="c-settings-account__error" role="alert">
          {getAuthMessage(presentation.messageKey, locale)}
        </p>
      ) : null}
      {consumerConnected || presentation?.actions.includes('open-top-level-workshop') ? (
        <WorkshopBrowserContinuationLink returnTo={safeReturnTo} />
      ) : null}
    </div>
  );
}
