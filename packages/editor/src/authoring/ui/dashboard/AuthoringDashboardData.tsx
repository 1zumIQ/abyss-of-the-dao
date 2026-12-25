'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import useSWR from 'swr';

import { shouldWithdrawWorkshopData, WorkshopDataError } from '@daoyuan/workshop-client/data';
import { StatePanel } from '@daoyuan/ui/state-panel';
import { DataFailure } from '@daoyuan/workshop-client/shell/DataFailure';
import { StaleData } from '@daoyuan/workshop-client/shell/StaleData';
import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import {
  normalizeAuthoringDashboardQuery,
  sameAuthoringDashboardQuery,
  type WorkshopAuthoringDashboardPageV1,
} from '@daoyuan/editor/authoring/domain/dashboard-page';

import { getAuthoringDashboardPage } from '../api/dashboard';
import type { AuthoringDashboardInitialState } from '@daoyuan/editor/authoring/domain/dashboard-initial-state';
import { authoringDataKeys } from '../data-keys';
import { authoringDashboardRefreshInterval, AuthoringDashboard } from './AuthoringDashboard';
import { messages } from './messages';
import { useDashboardQueryState } from './use-dashboard-query-state';

function initialStateMatchesAuthority(
  initial: AuthoringDashboardInitialState,
  snapshot: ReturnType<typeof useWorkshopBrowserAuth>['snapshot'],
): boolean {
  if (snapshot.session) {
    return initial.kind === 'ready' && initial.sessionKey === snapshot.session.sessionKey;
  }
  if (snapshot.status === 'unauthenticated') {
    return initial.kind === 'unauthenticated';
  }
  return true;
}

/** One value, so re-renders keep the reference its details show. */
const authenticationRequiredError = new WorkshopDataError('http-status', 'Authentication required', 401);

/**
 * Each session gets its own list state. This list combines a server-rendered fallback with
 * `keepPreviousData`, the one case where SWR could show a page kept from another session although the
 * data provider rotates its cache scope: remounting drops it. Until the browser confirms a session the
 * server-rendered one stands in, so confirming it keeps the list and any search being typed.
 */
export function AuthoringDashboardData({
  initial,
}: Readonly<{ initial: AuthoringDashboardInitialState }>) {
  const { snapshot } = useWorkshopBrowserAuth();
  return <SessionAuthoringDashboard key={snapshot.session?.sessionKey ?? initial.sessionKey ?? ''} initial={initial} />;
}

function SessionAuthoringDashboard({
  initial,
}: Readonly<{ initial: AuthoringDashboardInitialState }>) {
  const translateCopy = useTranslations(messages);
  const { snapshot } = useWorkshopBrowserAuth();
  const initialActive = initialStateMatchesAuthority(initial, snapshot);
  const authenticationRequired = snapshot.status === 'unauthenticated'
    || (initialActive && initial.kind === 'unauthenticated');
  const [query, setQuery] = useDashboardQueryState();
  const request = normalizeAuthoringDashboardQuery(query);
  const initialPage = initialActive && initial.kind === 'ready'
    && sameAuthoringDashboardQuery(initial.dashboard.query, request)
    ? initial.dashboard
    : undefined;
  const { data, error, mutate } = useSWR<
    WorkshopAuthoringDashboardPageV1,
    WorkshopDataError
  >(
    authenticationRequired ? null : authoringDataKeys.dashboardPage(request),
    () => getAuthoringDashboardPage(request),
    {
      fallbackData: initialPage,
      keepPreviousData: true,
      revalidateOnMount: initialPage ? false : undefined,
      refreshInterval: (page) => authoringDashboardRefreshInterval(page),
    },
  );

  const failureError = authenticationRequired
    ? authenticationRequiredError
    : error;
  if (failureError && (!data || shouldWithdrawWorkshopData(failureError))) {
    return (
      <DataFailure
        error={failureError}
        forbiddenDescription={translateCopy('authoringdashboarddata.thisAccountCannotUseTheCreationCenter')}
        forbiddenTitle={translateCopy('authoringdashboarddata.thisAccountDoesNotHaveCreationPermissions')}
        // The dashboard's failure is the whole page.
        headingLevel={1}
        onRetry={mutate}
        returnTo="/workshop/dashboard"
        scopeLabel={translateCopy('authoringdashboard.creationCenter')}
      />
    );
  }

  if (!data) {
    return (
      <StatePanel
        eyebrow={translateCopy('authoringdashboard.creationCenter')}
        title={translateCopy('authoringdashboarddata.loadingYourWorks')}
        description={translateCopy('authoringdashboarddata.loadingDraftsReviewsAndPublicationStatus')}
      />
    );
  }

  // While the next page loads SWR keeps the previous one: its rows and total answer another query, and
  // its counts another ownership scope. Permissions and usage belong to the session.
  const rowsCurrent = sameAuthoringDashboardQuery(data.query, request);
  return (
    <StaleData
      error={error}
      description={translateCopy('authoringdashboarddata.thisRefreshFailedYouCanViewWorksButCreation')}
      legend={translateCopy('authoringdashboarddata.outdatedCreationDataRelatedActionsArePaused')}
      onRetry={mutate}
      subject={translateCopy('authoringdashboarddata.staleSubject')}
    >
      <AuthoringDashboard
        dashboard={data}
        counts={data.query.ownership === request.ownership ? data.counts : null}
        list={rowsCurrent ? { packages: data.packages, totalCount: data.pagination.totalCount } : null}
        query={query}
        onQueryChange={setQuery}
        actionsDisabled={Boolean(error)}
      />
    </StaleData>
  );
}
