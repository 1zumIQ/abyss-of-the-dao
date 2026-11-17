'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import useSWR from 'swr';

import { shouldWithdrawWorkshopData, WorkshopDataError } from '@daoyuan/workshop-client/data';
import { StatePanel } from '@daoyuan/ui/state-panel';
import { DataFailure } from '@daoyuan/workshop-client/shell/DataFailure';
import { StaleData } from '@daoyuan/workshop-client/shell/StaleData';
import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import {
  type WorkshopAuthoringDashboardPageV1,
  type WorkshopAuthoringDashboardQueryV1,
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

function sameQuery(
  left: WorkshopAuthoringDashboardQueryV1,
  right: WorkshopAuthoringDashboardQueryV1,
): boolean {
  return left.ownership === right.ownership
    && left.query === right.query
    && left.type === right.type
    && left.stage === right.stage
    && left.sort === right.sort
    && left.stat === right.stat
    && left.offset === right.offset
    && left.limit === right.limit;
}

export function AuthoringDashboardData({
  initial,
}: Readonly<{ initial: AuthoringDashboardInitialState }>) {
  const translateCopy = useTranslations(messages);
  const { snapshot } = useWorkshopBrowserAuth();
  const initialActive = initialStateMatchesAuthority(initial, snapshot);
  const authenticationRequired = snapshot.status === 'unauthenticated'
    || (initialActive && initial.kind === 'unauthenticated');
  const [query, setQuery] = useDashboardQueryState();
  const requestQuery = query.query === query.query.trim().normalize('NFC')
    ? query
    : { ...query, query: query.query.trim().normalize('NFC') };
  const initialPage = initialActive && initial.kind === 'ready'
    && sameQuery(initial.dashboard.query, requestQuery)
    ? initial.dashboard
    : undefined;
  const { data, error, isLoading, mutate } = useSWR<
    WorkshopAuthoringDashboardPageV1,
    WorkshopDataError
  >(
    authenticationRequired ? null : authoringDataKeys.dashboardPage(requestQuery),
    () => getAuthoringDashboardPage(requestQuery),
    {
      fallbackData: initialPage,
      keepPreviousData: true,
      revalidateOnMount: initialPage ? false : undefined,
      refreshInterval: (page) => authoringDashboardRefreshInterval(page),
    },
  );

  const failureError = authenticationRequired
    ? new WorkshopDataError('http', 'Authentication required', 401)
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

  const pageMatchesQuery = sameQuery(data.query, requestQuery);
  // SWR may retain the previous key's data during a page transition. In
  // particular, never show an author's rows after switching to administrator scope.
  const visibleDashboard = pageMatchesQuery
    ? data
    : {
        ...data,
        packages: [],
        counts: {
          ...data.counts,
          ownedModCount: 0,
          manageableDlcCount: 0,
          mutableDraftCount: 0,
          pendingReviewCount: 0,
          publishedPackageCount: 0,
          modCount: 0,
        },
      };

  return (
    <StaleData
      error={error}
      description={translateCopy('authoringdashboarddata.thisRefreshFailedYouCanViewWorksButCreation')}
      legend={translateCopy('authoringdashboarddata.outdatedCreationDataRelatedActionsArePaused')}
      onRetry={mutate}
      subject={translateCopy('authoringdashboarddata.staleSubject')}
    >
      <AuthoringDashboard
        dashboard={visibleDashboard}
        query={query}
        onQueryChange={setQuery}
        totalCount={pageMatchesQuery ? data.pagination.totalCount : 0}
        modCount={pageMatchesQuery ? data.counts.modCount : 0}
        isLoading={isLoading || !pageMatchesQuery}
        actionsDisabled={Boolean(error) || !pageMatchesQuery}
      />
    </StaleData>
  );
}
