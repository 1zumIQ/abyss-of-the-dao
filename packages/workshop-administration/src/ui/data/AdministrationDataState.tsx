'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import type { Route } from 'next';
import type { ReactNode } from 'react';

import { Button } from '@daoyuan/ui/button';
import { shouldWithdrawWorkshopData, workshopDataFailureKind } from '@daoyuan/workshop-client/data';
import { DataFailure } from '@daoyuan/workshop-client/shell/DataFailure';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import { StaleData } from '@daoyuan/workshop-client/shell/StaleData';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import { AdministrationReturnActions } from '../admin-page';
import { AdministrationCrumbs, AdministrationIdChip } from '../administration-detail';
import {
  useManagementNavigationAccess,
  useManagementPageDestination,
} from '../administration-navigation';
import { ManagementLoading } from '../management-loading';

/**
 * A record page's missing state, shown inside the frame in place of the public not-found page: what
 * is missing, the ID that was asked for, and the list to go back to.
 */
export type AdministrationMissingRecord = Readonly<{
  title: string;
  /** The ID the page was opened with, offered for copying. */
  requested: string;
  /** The list the record belongs to: the crumb over the state ("Works / Not found") and its button. */
  back: Readonly<{ href: Route; label: string; list: string }>;
}>;

/**
 * Whether a record page's read says the record isn't there. Such a page leaves out its own head: the
 * missing state opens with the crumbs back to the list.
 */
export function isAdministrationRecordMissing(error: unknown): boolean {
  return workshopDataFailureKind(error) === 'not_found';
}

/** How a list or record names itself while a failed refresh pauses it; see StaleData. */
type AdministrationStaleCopy = Readonly<{
  /** "list" in "Showing the list from 9:41 AM". */
  subject?: string;
  /** What is paused: "Refreshing failed, so unlisting and restoring are paused until it works." */
  description?: string;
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
  stale,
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
  stale?: AdministrationStaleCopy;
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
      <AdministrationStaleData error={error} reset={reset} stale={stale}>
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
    <ManagementLoading
      description={loadingDescription}
      shape={loadingShape}
      title={loadingTitle}
    />
  );
}

/** Content a failed refresh keeps readable, under the administration note, with its actions paused. */
export function AdministrationStaleData({
  children,
  error,
  reset,
  stale,
}: Readonly<{
  children: ReactNode;
  error: unknown;
  reset: () => void;
  stale?: AdministrationStaleCopy;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <StaleData
      error={error}
      description={stale?.description ?? translateCopy("administrationstaledata.changesArePaused")}
      legend={translateCopy("administrationstaledata.outdatedAdministrationDataActionsPaused")}
      onRetry={reset}
      subject={stale?.subject}
    >
      {children}
    </StaleData>
  );
}

/** A read's failure in the list area; the frame around it stays. */
export function AdministrationDataFailure({
  details,
  error,
  missing,
  reset,
  returnTo,
}: Readonly<{
  /** The failure's copyable facts, when `error` only stands in for another client's failure. */
  details?: WorkshopFailureDetailsData;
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
      details={details}
      error={error}
      missing={missing}
      reset={reset}
      returnTo={returnTo}
    />
  );
}

function AdministrationFailure({
  details,
  error,
  forbidden,
  missing,
  reset,
  returnTo,
}: Readonly<{
  details?: WorkshopFailureDetailsData;
  error: unknown;
  forbidden?: Readonly<{ title: string; description: string; actions: ReactNode }>;
  missing?: AdministrationMissingRecord;
  reset: () => void;
  returnTo: string;
}>) {
  const translateCopy = useTranslations(messages);
  const destination = useManagementPageDestination();
  const recordMissing = missing !== undefined && isAdministrationRecordMissing(error);
  const failure = (
    <DataFailure
      details={details}
      error={error}
      // A missing record's state stands where the record's own head would be.
      headingLevel={recordMissing ? 1 : 2}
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
            label={translateCopy('administrationmissing.requested')}
            value={missing.requested}
          />
        ),
      } : undefined}
      onRetry={reset}
      pageLabel={destination?.label}
      returnTo={returnTo}
      scopeLabel={translateCopy("administrationdatafailure.administration")}
    />
  );
  // A missing record opens with the way back to its list, where the page head would be.
  if (!recordMissing) return failure;
  return (
    <div className="c-admin-missing">
      <AdministrationCrumbs
        crumbs={[{ href: missing.back.href, label: missing.back.list }]}
        current={translateCopy('administrationmissing.notFound')}
      />
      {failure}
    </div>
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
