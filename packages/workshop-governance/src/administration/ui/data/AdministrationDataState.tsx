'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import type { Route } from 'next';
import type { ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';

import { AppEntranceHold } from '@daoyuan/ui/app-entrance';
import { Button } from '@daoyuan/ui/button';
import { shouldWithdrawWorkshopData, workshopDataFailureKind } from '@daoyuan/workshop-client/data';
import { DataFailure } from '@daoyuan/workshop-client/shell/DataFailure';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import { StaleData } from '@daoyuan/workshop-client/shell/StaleData';
import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import { AdministrationReturnActions } from '../admin-page';
import { AdministrationIdChip } from '../administration-detail';
import {
  useManagementNavigationAccess,
  useManagementPageDestination,
} from '../administration-navigation';

/**
 * A record page's missing state, shown inside the frame in place of the public not-found page: what
 * is missing, the ID that was asked for, and the list to go back to.
 */
export type AdministrationMissingRecord = Readonly<{
  title: string;
  /** The ID the page was opened with, offered for copying. */
  requested: string;
  back: Readonly<{ href: Route; label: string }>;
}>;

/**
 * Owns every administration read's lifecycle: an access failure withdraws
 * cached data, cached data stays mounted with actions paused while a refresh
 * fails, a failure without data replaces the content, and otherwise the
 * list-shaped skeleton shows.
 */
export function AdministrationDataState<Data>({
  children,
  loadingDescription,
  loadingShape = 'list',
  loadingTitle,
  missing,
  returnTo,
  state,
}: Readonly<{
  children: (data: Data, actionsDisabled: boolean) => ReactNode;
  loadingDescription: string;
  /** A searchable list's toolbar over its rows, or one lane's table among several on the page. */
  loadingShape?: 'lane' | 'list';
  loadingTitle: string;
  /** A record page's missing state; without one a 404 reads as a service failure. */
  missing?: AdministrationMissingRecord;
  returnTo: string;
  state: Readonly<{
    data: Data | undefined;
    error: unknown;
    mutate: () => Promise<unknown>;
  }>;
}>) {
  const { data, error } = state;
  const reset = () => { void state.mutate(); };
  if (shouldWithdrawWorkshopData(error)) {
    return (
      <AdministrationDataFailure
        error={error}
        missing={missing}
        reset={reset}
        returnTo={returnTo}
      />
    );
  }
  if (data !== undefined) {
    return (
      <AdministrationStaleData error={error} reset={reset}>
        {children(data, Boolean(error))}
      </AdministrationStaleData>
    );
  }
  if (error) {
    return (
      <AdministrationDataFailure
        error={error}
        missing={missing}
        reset={reset}
        returnTo={returnTo}
      />
    );
  }
  return (
    <AdministrationDataLoading
      description={loadingDescription}
      shape={loadingShape}
      title={loadingTitle}
    />
  );
}

function AdministrationStaleData({
  children,
  error,
  reset,
}: Readonly<{
  children: ReactNode;
  error: unknown;
  reset: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <StaleData
      error={error}
      description={translateCopy("administrationstaledata.thisRefreshFailedAllAdministrationFormsArePausedTo")}
      legend={translateCopy("administrationstaledata.outdatedAdministrationDataActionsPaused")}
      onRetry={reset}
    >
      {children}
    </StaleData>
  );
}

/** A read's failure in the list area; the frame around it stays. */
export function AdministrationDataFailure({
  error,
  missing,
  reset,
  returnTo,
}: Readonly<{
  error: unknown;
  missing?: AdministrationMissingRecord;
  reset: () => void;
  returnTo: string;
}>) {
  if (workshopDataFailureKind(error) === 'forbidden') {
    return <AdministrationAccessDenied error={error} reset={reset} returnTo={returnTo} />;
  }
  return (
    <AdministrationFailure
      error={error}
      missing={missing}
      reset={reset}
      returnTo={returnTo}
    />
  );
}

function AdministrationFailure({
  error,
  forbidden,
  missing,
  reset,
  returnTo,
}: Readonly<{
  error: unknown;
  forbidden?: Readonly<{ title: string; description: string; actions: ReactNode }>;
  missing?: AdministrationMissingRecord;
  reset: () => void;
  returnTo: string;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <DataFailure
      error={error}
      forbiddenActions={forbidden?.actions}
      forbiddenDescription={forbidden?.description ?? ''}
      forbiddenTitle={forbidden?.title ?? ''}
      missing={missing ? {
        title: missing.title,
        description: translateCopy('administrationmissing.description'),
        action: (
          <Button asChild variant="outline">
            <NavigationLink href={missing.back.href}>{missing.back.label}</NavigationLink>
          </Button>
        ),
        details: (
          <AdministrationIdChip
            copyLabel={translateCopy('administrationmissing.copyRequestedId')}
            label={translateCopy('administrationmissing.requested')}
            operation="copy_missing_record_id"
            value={missing.requested}
          />
        ),
      } : undefined}
      onRetry={reset}
      returnTo={returnTo}
      scopeLabel={translateCopy("administrationdatafailure.administration")}
    />
  );
}

/**
 * A refusal that says who is signed in and who can help. It names the page and who it is for, never
 * asks a signed-in account to sign in again, and sends a reviewer back to the Review desk.
 */
function AdministrationAccessDenied({
  error,
  reset,
  returnTo,
}: Readonly<{ error: unknown; reset: () => void; returnTo: string }>) {
  const translateCopy = useTranslations(messages);
  const destination = useManagementPageDestination();
  const navigation = useManagementNavigationAccess();
  const profile = useWorkshopBrowserAuth().snapshot.session?.profile;

  const title = destination === undefined
    ? translateCopy('administrationdenied.thisPageIsForAdministrators')
    : destination.audience === 'reviewers'
      ? translateCopy('administrationdenied.pageIsForReviewersAndAdministrators', { page: destination.label })
      : translateCopy('administrationdenied.pageIsForAdministrators', { page: destination.label });
  const account = profile
    ? { name: profile.displayName, username: profile.username }
    : undefined;
  const description = account === undefined
    ? translateCopy('administrationdenied.anAdministratorCanGrantThisAccountAccess')
    : navigation?.access === 'reviewer'
      ? translateCopy('administrationdenied.signedInAsReviewer', account)
      : translateCopy('administrationdenied.signedInAs', account);
  const reviewer = navigation?.destinations.includes('review') ?? false;

  return (
    <AdministrationFailure
      error={error}
      forbidden={{
        title,
        description,
        actions: reviewer ? (
          <Button asChild variant="outline">
            <NavigationLink href={'/workshop/review' as Route}>
              <ShieldCheck aria-hidden="true" />
              {translateCopy('administrationdenied.backToTheReviewDesk')}
            </NavigationLink>
          </Button>
        ) : <AdministrationReturnActions />,
      }}
      reset={reset}
      returnTo={returnTo}
    />
  );
}

/** One skeleton in the list's final shape, inside the frame; a document load keeps the preloader over it. */
function AdministrationDataLoading({
  description,
  shape,
  title,
}: Readonly<{ description: string; shape: 'lane' | 'list'; title: string }>) {
  const rows = shape === 'list' ? [0, 1, 2, 3, 4] : [0, 1];
  return (
    <div aria-label={title} className="c-admin-skel" role="status">
      <AppEntranceHold />
      {shape === 'list' ? <span aria-hidden="true" className="c-skeleton c-admin-skel__toolbar" /> : null}
      <div aria-hidden="true" className="c-admin-skel__table">
        {rows.map((row) => (
          <div key={row} className="c-admin-skel__row">
            <span className="c-skeleton c-admin-skel__cover" />
            <span className="c-skeleton c-admin-skel__line" />
            <span className="c-skeleton c-admin-skel__pill" />
          </div>
        ))}
      </div>
      <span className="sr-only">{description}</span>
    </div>
  );
}
