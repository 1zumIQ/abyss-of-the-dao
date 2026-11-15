'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { CircleAlert, FileQuestion, ShieldCheck } from 'lucide-react';
import { messages } from './messages';


import { notFound } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import {
  workshopDataFailureKind,
  WorkshopDataError,
  type WorkshopDataFailureKind,
} from '@daoyuan/workshop-client/data';
import { StatePanel } from '@daoyuan/ui/state-panel';

import { RefreshActionButton } from '@daoyuan/ui/refresh-action-button';
import { LoginAction } from './LoginAction';
import { useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';
import { FailureDetails } from './FailureDetails';

type ReconciliationState =
  | 'checking'
  | 'mismatch'
  | 'session-unavailable'
  | 'unauthenticated';

export type DataFailureProps = Readonly<{
  error: unknown;
  fallbackTitle?: string;
  contextDescription?: string;
  forbiddenActions?: ReactNode;
  forbiddenDescription: string;
  forbiddenTitle: string;
  /**
   * The record's own missing state, shown in place when the record itself is missing, so the page
   * around it stays. It takes precedence over `notFoundWhenMissing`.
   */
  missing?: Readonly<{
    title: string;
    description: ReactNode;
    action?: ReactNode;
    details?: ReactNode;
  }>;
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

function AuthenticationFailure({
  error,
  onRetry,
  returnTo,
  scopeLabel,
}: Pick<DataFailureProps, 'error' | 'onRetry' | 'returnTo' | 'scopeLabel'>) {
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
      <LoginAction returnTo={returnTo} />
    );
  } else if (reconciliation === 'mismatch') {
    title = translateCopy("workshopauthenticationfailure.signInStateIsOutOfSync");
    description = translateCopy("workshopauthenticationfailure.theBrowserShowsAConnectionButTheServerDid");
    action = (
      <>
        <LoginAction
          returnTo={returnTo}
          secondaryAction={(
            <RefreshActionButton
              label={translateCopy("workshopauthenticationfailure.reload")}
              onClick={onRetry}
              presentation="label"
            />
          )}
        >
          {translateCopy("workshopauthenticationfailure.signInAgain")}</LoginAction>
      </>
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
        variant="default"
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
      details={error instanceof WorkshopDataError ? <FailureDetails failureId={error.failureId} code={error.code} /> : null}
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

export function DataFailure({
  error,
  fallbackTitle,
  contextDescription,
  forbiddenActions,
  forbiddenDescription,
  forbiddenTitle,
  missing,
  notFoundWhenMissing = false,
  onRetry,
  returnTo,
  scopeLabel,
}: DataFailureProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const kind = workshopDataFailureKind(error);
  if (missing && kind === 'not_found') {
    return (
      <div aria-live="polite" role="alert">
        <StatePanel
          icon={<FileQuestion strokeWidth={1.5} />}
          eyebrow={scopeLabel}
          title={missing.title}
          description={missing.description}
          action={missing.action}
          details={missing.details}
        />
      </div>
    );
  }
  if (notFoundWhenMissing && kind === 'not_found') notFound();
  let title: string;
  let description: ReactNode;
  let action: ReactNode;

  if (kind === 'authentication') {
    return (
      <div aria-live="polite" role="alert">
        <AuthenticationFailure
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
        variant="default"
      />
    );
  }

  return (
    <div aria-live="polite" role="alert">
      <StatePanel
        icon={kind === 'forbidden' ? <ShieldCheck strokeWidth={1.5} /> : <CircleAlert strokeWidth={1.5} />}
        tone={kind === 'forbidden' ? 'neutral' : 'error'}
        eyebrow={scopeLabel}
        title={title}
        description={description}
        action={action}
        details={error instanceof WorkshopDataError ? <FailureDetails failureId={error.failureId} code={error.code} /> : null}
      />
    </div>
  );
}
