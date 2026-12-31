'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { CircleAlert, FileQuestion, ShieldCheck } from 'lucide-react';
import { messages } from './messages';


import { isBrowserAuthLoginPending, type AuthAdapterFailure } from '@daoyuan/auth/browser';
import { notFound } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import {
  workshopDataFailureKind,
  type WorkshopDataFailureKind,
} from '@daoyuan/workshop-client/data';
import { Button } from '@daoyuan/ui/button';
import { RefreshActionButton } from '@daoyuan/ui/refresh-action-button';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';

import { workshopAuthFailureDetails } from './auth-failure-reporting';
import { LoginAction } from './LoginAction';
import { useWorkshopBrowserAuth } from './useWorkshopBrowserAuth';
import { workshopDataFailureDetails } from './client-http';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import { FailureDetails } from './FailureDetails';

type ReconciliationState = Readonly<
  | { status: 'checking' | 'mismatch' | 'unauthenticated' }
  /** The session could not be read; `failure` says why when the auth client could. */
  | { status: 'session-unavailable'; failure?: AuthAdapterFailure }
>;

export type DataFailureProps = Readonly<{
  error: unknown;
  fallbackTitle?: string;
  contextDescription?: string;
  /** The failure's copyable facts, when `error` only stands in for another client's failure. */
  details?: WorkshopFailureDetailsData;
  forbiddenActions?: ReactNode;
  forbiddenDescription: string;
  forbiddenTitle: string;
  /**
   * The state's heading: 2 under the page's own head (the default), 1 where the state stands in for
   * the page head, as a missing record or a page that is nothing but its data does.
   */
  headingLevel?: 1 | 2;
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
  /** The page or list that failed, which a failure's title names: "Works couldn’t load". */
  pageLabel?: string;
  /** The page beside the failure holds work that leaving for Discord would lose. */
  preserveDocument?: boolean;
  returnTo: string;
  /** The section the page belongs to, which the sign-in state names: "Administration needs a Discord sign-in." */
  scopeLabel: string;
}>;

/**
 * A data state drawn inside the page's own frame, as the management boards draw it: a bordered panel
 * with an icon in a disc, the title, one sentence, any details, the actions and a quiet diagnostics
 * line. The frame around it (rail, page head, filters) stays.
 */
function WorkshopStateCard({
  action,
  details,
  diagnostics,
  description,
  headingLevel = 2,
  icon,
  title,
  tone = 'neutral',
}: Readonly<{
  action?: ReactNode;
  /** Shown between the sentence and the actions, such as the ID a missing record was asked for. */
  details?: ReactNode;
  diagnostics?: ReactNode;
  description: ReactNode;
  headingLevel?: 1 | 2;
  icon: ReactNode;
  title: ReactNode;
  tone?: 'neutral' | 'error';
}>) {
  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  return (
    <section className="c-workshop-state" data-tone={tone}>
      <span aria-hidden="true" className="c-workshop-state__icon">{icon}</span>
      <Heading className="c-workshop-state__title">{title}</Heading>
      <p className="c-workshop-state__description">{description}</p>
      {details ? <div className="c-workshop-state__details">{details}</div> : null}
      {action ? <div className="c-workshop-state__actions">{action}</div> : null}
      {diagnostics ? <div className="c-workshop-state__diagnostics">{diagnostics}</div> : null}
    </section>
  );
}

type FailureCopy = Readonly<{
  title: string;
  description: string;
}>;

function AuthenticationFailure({
  details,
  error,
  headingLevel,
  onRetry,
  preserveDocument,
  returnTo,
  scopeLabel,
}: Pick<DataFailureProps, 'details' | 'error' | 'headingLevel' | 'onRetry' | 'preserveDocument' | 'returnTo' | 'scopeLabel'>) {
  const translateCopy = useTranslations(messages);
  const { facade, snapshot } = useWorkshopBrowserAuth();
  const retryRef = useRef(onRetry);
  const facadeRef = useRef(facade);
  const [reconciliation, setReconciliation] =
    useState<ReconciliationState>({ status: 'checking' });
  // The account the forced check runs for, once the browser reports it signed in. The check itself
  // reports loading and then the same account again, so it must outlive status changes and
  // re-renders; it runs once per account and ends only on unmount or when another account
  // replaces this one.
  const [checkedAccount, setCheckedAccount] = useState<string | null>(null);
  // A session key is never empty, so an authenticated snapshot without its session still counts once.
  const account = snapshot.status === 'authenticated' ? snapshot.session?.sessionKey ?? '' : null;
  if (account !== null && account !== checkedAccount) {
    setCheckedAccount(account);
    setReconciliation({ status: 'checking' });
  }

  useEffect(() => {
    retryRef.current = onRetry;
    facadeRef.current = facade;
  }, [facade, onRetry]);

  useEffect(() => {
    if (checkedAccount === null) return;
    const check = fork(Effect.gen(function* () {
      const result = yield* portStep(() => facadeRef.current.loadSession({ force: true }));
      if (result.kind === 'unauthenticated') {
        setReconciliation({ status: 'unauthenticated' });
        return;
      }
      if (result.kind !== 'authenticated') {
        setReconciliation({
          status: 'session-unavailable',
          ...(result.kind === 'failure' ? { failure: result.failure } : {}),
        });
        return;
      }
      yield* portStep(() => retryRef.current()).pipe(
        // A failed retry is the out-of-sync state set next; the retried read keeps its own error and response detail stays private.
        Effect.ignore,
      );
      setReconciliation({ status: 'mismatch' });
    }).pipe(
      // The auth client answers its own failures, so a rejection is a bug the page's error handler reports.
      Effect.tapError(() => Effect.sync(() => setReconciliation({ status: 'session-unavailable' }))),
    ));
    return () => {
      check.interruptUnsafe();
    };
  }, [checkedAccount]);

  const mismatch = reconciliation.status === 'mismatch';
  // A sign-in reads the session itself. Its action stays in place through those reads, because
  // removing it cancels the sign-in.
  const unauthenticated = snapshot.status === 'unauthenticated'
    || reconciliation.status === 'unauthenticated'
    || (!mismatch && isBrowserAuthLoginPending(snapshot.flow));
  // The out-of-sync and could-not-be-confirmed states below; otherwise the check is still running.
  const signInConcluded = mismatch
    || snapshot.status === 'error'
    || reconciliation.status === 'session-unavailable';
  const sessionFailure = reconciliation.status === 'session-unavailable' && reconciliation.failure !== undefined
    ? workshopAuthFailureDetails(reconciliation.failure)
    : null;
  let title: string;
  let description: string;
  let action: ReactNode;

  if (unauthenticated) {
    title = translateCopy("failurestate.signInToManageTheWorkshop");
    description = translateCopy("failurestate.needsADiscordSignIn", { scope: scopeLabel });
    action = (
      <LoginAction preserveDocument={preserveDocument} returnTo={returnTo} />
    );
  } else if (mismatch) {
    title = translateCopy("workshopauthenticationfailure.signInStateIsOutOfSync");
    description = translateCopy("workshopauthenticationfailure.theBrowserShowsAConnectionButTheServerDid");
    action = (
      <LoginAction
        preserveDocument={preserveDocument}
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
    );
  } else if (
    snapshot.status === 'error'
    || reconciliation.status === 'session-unavailable'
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
    <WorkshopStateCard
      action={action}
      description={description}
      // Signing in is the whole answer, and a check in progress has nothing to report yet;
      // a sign-in that could not be confirmed or is out of sync keeps its diagnostics.
      diagnostics={!unauthenticated && signInConcluded
        ? <FailureDetails {...sessionFailure ?? details ?? workshopDataFailureDetails(error)} line />
        : null}
      headingLevel={headingLevel}
      icon={<ShieldCheck />}
      title={title}
    />
  );
}

/**
 * A read that failed for the server's sake: the list area says it couldn't load and keeps the search
 * and filters. Too many requests asks the reader to wait, and a page older than the server asks for a
 * reload.
 */
function copyFor(kind: Exclude<
  WorkshopDataFailureKind,
  'authentication' | 'forbidden' | 'not_found'
>, pageLabel: string, locale: Locale = DEFAULT_LOCALE): FailureCopy {
  if (kind === 'rate_limited') {
    return {
      title: translate(messages, locale, "copyfor.tooManyRequests"),
      description: translate(messages, locale, "copyfor.waitAMomentBeforeReloading"),
    };
  }
  if (kind === 'contract') {
    // The page itself is older than the server, so it has to reload rather than ask again.
    return {
      title: translate(messages, locale, "copyfor.needsToRefresh", { value1: pageLabel }),
      description: translate(messages, locale, "copyfor.thisPageCannotRecognizeTheServerResponseRefreshThe"),
    };
  }
  return {
    title: translate(messages, locale, "failurestate.couldNotLoad", { page: pageLabel }),
    description: translate(messages, locale, "failurestate.theServerDidNotAnswer"),
  };
}

export function DataFailure({
  error,
  fallbackTitle,
  contextDescription,
  details,
  forbiddenActions,
  forbiddenDescription,
  forbiddenTitle,
  headingLevel,
  missing,
  notFoundWhenMissing = false,
  onRetry,
  pageLabel,
  preserveDocument,
  returnTo,
  scopeLabel,
}: DataFailureProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const kind = workshopDataFailureKind(error);
  if (missing && kind === 'not_found') {
    return (
      <div aria-live="polite" role="alert">
        <WorkshopStateCard
          action={missing.action}
          description={missing.description}
          details={missing.details}
          headingLevel={headingLevel}
          icon={<FileQuestion />}
          title={missing.title}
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
          details={details}
          error={error}
          headingLevel={headingLevel}
          onRetry={onRetry}
          preserveDocument={preserveDocument}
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
      pageLabel ?? scopeLabel, locale,
    );
    const usesFallbackCopy = copyKind === 'unavailable' || copyKind === 'unexpected';
    title = usesFallbackCopy
      ? fallbackTitle ?? copy.title
      : copy.title;
    description = usesFallbackCopy
      ? contextDescription ?? copy.description
      : contextDescription ? <>{copy.description} {contextDescription}</> : copy.description;
    // A page older than the server gets the same answer again, so it leads with its own reload; two
    // reads that only disagree, which look the same here, are settled by reading again.
    const outdated = copyKind === 'contract';
    action = <>
      {outdated ? (
        <Button onClick={() => { window.location.reload(); }} type="button">
          {translateCopy("failurestate.reloadPage")}
        </Button>
      ) : null}
      <Button onClick={() => { void onRetry(); }} type="button" variant={outdated ? 'outline' : 'default'}>
        {translateCopy("failurestate.tryAgain")}
      </Button>
    </>;
  }

  return (
    <div aria-live="polite" role="alert">
      <WorkshopStateCard
        action={action}
        description={description}
        // A refusal says who can help; a failure carries the line support needs.
        diagnostics={kind !== 'forbidden'
          ? <FailureDetails {...details ?? workshopDataFailureDetails(error)} line />
          : null}
        headingLevel={headingLevel}
        icon={kind === 'forbidden' ? <ShieldCheck /> : <CircleAlert />}
        title={title}
        tone={kind === 'forbidden' ? 'neutral' : 'error'}
      />
    </div>
  );
}
