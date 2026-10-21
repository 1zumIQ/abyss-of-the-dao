'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { CircleAlert, ShieldCheck } from 'lucide-react';
import { messages } from '@/modules/shell/ui/messages';


import { notFound } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import {
  workshopDataFailureKind,
  WorkshopDataError,
  type WorkshopDataFailureKind,
} from '@/modules/client-data';
import { StatePanel } from '@daoyuan/ui/state-panel';

import { RefreshActionButton } from './RefreshActionButton';
import { WorkshopLoginAction } from './WorkshopLoginAction';
import { useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';
import { WorkshopFailureDetails } from './WorkshopFailureDetails';

type ReconciliationState =
  | 'checking'
  | 'mismatch'
  | 'session-unavailable'
  | 'unauthenticated';

export type WorkshopDataFailureProps = Readonly<{
  error: unknown;
  fallbackTitle?: string;
  contextDescription?: string;
  forbiddenActions?: ReactNode;
  forbiddenDescription: string;
  forbiddenTitle: string;
  /** Render the route's not-found page when the record itself is missing. */
  notFoundWhenMissing?: boolean;
  onRetry: () => void | Promise<unknown>;
  returnTo: string;
  scopeLabel: string;
}>;

type FailureCopy = Readonly<{
  title: string;
  description: string;
}>;

function WorkshopAuthenticationFailure({
  error,
  onRetry,
  returnTo,
  scopeLabel,
}: Pick<WorkshopDataFailureProps, 'error' | 'onRetry' | 'returnTo' | 'scopeLabel'>) {
  const translateCopy = useTranslations(messages);
  const { facade, snapshot } = useWorkshopBrowserAuth();
  const retryRef = useRef(onRetry);
  const attemptedRef = useRef(false);
  const [reconciliation, setReconciliation] =
    useState<ReconciliationState>('checking');

  useEffect(() => {
    retryRef.current = onRetry;
  }, [onRetry]);

  useEffect(() => {
    if (snapshot.status !== 'authenticated' || attemptedRef.current) return;
    attemptedRef.current = true;
    let active = true;
    void facade.loadSession({ force: true }).then(async (result) => {
      if (!active) return;
      if (result.kind === 'unauthenticated') {
        setReconciliation('unauthenticated');
        return;
      }
      if (result.kind !== 'authenticated') {
        setReconciliation('session-unavailable');
        return;
      }
      try {
        await retryRef.current();
      } catch {
        // The visible state below owns recovery; response detail stays private.
      }
      if (active) setReconciliation('mismatch');
    }).catch(() => {
      if (active) setReconciliation('session-unavailable');
    });
    return () => {
      active = false;
    };
  }, [facade, snapshot.status]);

  const unauthenticated = snapshot.status === 'unauthenticated'
    || reconciliation === 'unauthenticated';
  let title: string;
  let description: string;
  let action: ReactNode;

  if (unauthenticated) {
    title = translateCopy("workshopauthenticationfailure.signInToContinueTo", { value1: String(scopeLabel) });
    description = translateCopy("workshopauthenticationfailure.usesTheSameDiscordSessionAsTheWiki", { value1: String(scopeLabel) });
    action = (
      <div className="c-workshop-access-actions">
        <WorkshopLoginAction
          className="c-button c-button--outline c-button--lg"
          returnTo={returnTo}
        />
      </div>
    );
  } else if (reconciliation === 'mismatch') {
    title = translateCopy("workshopauthenticationfailure.signInStateIsOutOfSync");
    description = translateCopy("workshopauthenticationfailure.theBrowserShowsAConnectionButTheServerDid");
    action = (
      <div className="c-workshop-access-actions">
        <WorkshopLoginAction
          className="c-button c-button--outline"
          returnTo={returnTo}
          secondaryAction={(
            <RefreshActionButton
              label={translateCopy("workshopauthenticationfailure.reload")}
              onClick={onRetry}
              presentation="label"
            />
          )}
        >
          {translateCopy("workshopauthenticationfailure.signInAgain")}</WorkshopLoginAction>
      </div>
    );
  } else if (
    snapshot.status === 'error'
    || reconciliation === 'session-unavailable'
  ) {
    title = translateCopy("workshopauthenticationfailure.signInStateCouldNotBeConfirmed");
    description = translateCopy("workshopauthenticationfailure.theSignInServiceDidNotReturnAUsable");
    action = (
      <RefreshActionButton
        label={translateCopy("workshopauthenticationfailure.reload")}
        onClick={onRetry}
        presentation="label"
      />
    );
  } else {
    title = translateCopy("workshopauthenticationfailure.checkingSignInState");
    description = translateCopy("workshopauthenticationfailure.checkingTheBrowserSessionAndPermissionsForPrivateData");
    action = null;
  }

  return (
    <StatePanel
      icon={<ShieldCheck strokeWidth={1.5} />}
      eyebrow={scopeLabel}
      title={title}
      description={description}
      action={action}
      details={error instanceof WorkshopDataError ? <WorkshopFailureDetails failureId={error.failureId} code={error.code} /> : null}
    />
  );
}

function copyFor(kind: Exclude<
  WorkshopDataFailureKind,
  'authentication' | 'forbidden' | 'not_found'
>, scopeLabel: string, locale: Locale = DEFAULT_LOCALE): FailureCopy {
  switch (kind) {
    case 'network':
      return {
        title: translate(messages, locale, "copyfor.couldNotConnectTo", { value1: String(scopeLabel) }),
        description: translate(messages, locale, "copyfor.checkYourNetworkConnectionAndReloadServerDataHas"),
      };
    case 'rate_limited':
      return {
        title: translate(messages, locale, "copyfor.tooManyRequests"),
        description: translate(messages, locale, "copyfor.waitAMomentBeforeReloading"),
      };
    case 'contract':
      return {
        title: translate(messages, locale, "copyfor.needsToRefresh", { value1: String(scopeLabel) }),
        description: translate(messages, locale, "copyfor.thisPageCannotRecognizeTheServerResponseRefreshThe"),
      };
    case 'unavailable':
      return {
        title: translate(messages, locale, "copyfor.isTemporarilyUnavailable", { value1: String(scopeLabel) }),
        description: translate(messages, locale, "copyfor.theServiceDidNotReturnUsableDataReloadLater"),
      };
    case 'unexpected':
      return {
        title: translate(messages, locale, "copyfor.isTemporarilyUnavailable", { value1: String(scopeLabel) }),
        description: translate(messages, locale, "copyfor.thePageEncounteredAnUnexpectedProblemReloadToTry"),
      };
  }
}

export function WorkshopDataFailure({
  error,
  fallbackTitle,
  contextDescription,
  forbiddenActions,
  forbiddenDescription,
  forbiddenTitle,
  notFoundWhenMissing = false,
  onRetry,
  returnTo,
  scopeLabel,
}: WorkshopDataFailureProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const kind = workshopDataFailureKind(error);
  if (notFoundWhenMissing && kind === 'not_found') notFound();
  let title: string;
  let description: ReactNode;
  let action: ReactNode;

  if (kind === 'authentication') {
    return (
      <div aria-live="polite" role="alert">
        <WorkshopAuthenticationFailure
          error={error}
          onRetry={onRetry}
          returnTo={returnTo}
          scopeLabel={scopeLabel}
        />
      </div>
    );
  } else if (kind === 'forbidden') {
    title = forbiddenTitle;
    description = forbiddenDescription;
    action = forbiddenActions ?? null;
  } else {
    const copyKind = kind === 'not_found' ? 'unexpected' : kind;
    const copy = copyFor(
      copyKind,
      scopeLabel, locale,
    );
    const usesFallbackCopy = copyKind === 'unavailable' || copyKind === 'unexpected';
    title = usesFallbackCopy
      ? fallbackTitle ?? copy.title
      : copy.title;
    description = usesFallbackCopy
      ? contextDescription ?? copy.description
      : contextDescription ? <>{copy.description} {contextDescription}</> : copy.description;
    action = (
      <RefreshActionButton
        label={translateCopy("workshopauthenticationfailure.reload")}
        onClick={onRetry}
        presentation="label"
      />
    );
  }

  return (
    <div aria-live="polite" role="alert">
      <StatePanel
        icon={kind === 'forbidden' ? <ShieldCheck strokeWidth={1.5} /> : <CircleAlert strokeWidth={1.5} />}
        eyebrow={scopeLabel}
        title={title}
        description={description}
        action={action}
        details={error instanceof WorkshopDataError ? <WorkshopFailureDetails failureId={error.failureId} code={error.code} /> : null}
      />
    </div>
  );
}
