'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/dashboard/messages';


import useSWR from 'swr';

import { shouldWithdrawWorkshopData, WorkshopDataError } from '@daoyuan/workshop-client/data';
import { StatePanel } from '@daoyuan/ui/state-panel';
import { DataFailure } from '@daoyuan/workshop-client/shell/DataFailure';
import { StaleData } from '@daoyuan/workshop-client/shell/StaleData';
import {
  useWorkshopBrowserAuth,
} from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

import { getAuthoringDashboard } from '../api/dashboard';
import {
  authoringDashboardRefreshInterval,
  AuthoringDashboard,
} from './AuthoringDashboard';
import type {
  AuthoringDashboardInitialState,
} from '@/modules/authoring/domain/dashboard-initial-state';
import { authoringDataKeys } from '../data-keys';

const dashboardKey = authoringDataKeys.dashboard();

function initialStateMatchesAuthority(
  initial: AuthoringDashboardInitialState,
  snapshot: ReturnType<typeof useWorkshopBrowserAuth>['snapshot'],
): boolean {
  if (snapshot.session) {
    return initial.kind === 'ready'
      && initial.sessionKey === snapshot.session.sessionKey;
  }
  if (snapshot.status === 'unauthenticated') {
    return initial.kind === 'unauthenticated';
  }
  return true;
}

export function AuthoringDashboardData({
  initial,
}: Readonly<{
  initial: AuthoringDashboardInitialState;
}>) {
  const translateCopy = useTranslations(messages);
  const { snapshot } = useWorkshopBrowserAuth();
  const initialActive = initialStateMatchesAuthority(initial, snapshot);
  const {
    data,
    error,
    isLoading,
    mutate,
  } = useSWR<
    Awaited<ReturnType<typeof getAuthoringDashboard>>,
    WorkshopDataError
  >(
    dashboardKey,
    getAuthoringDashboard,
    {
      fallbackData: initialActive && initial.kind === 'ready'
        ? initial.dashboard
        : undefined,
      revalidateOnMount: initialActive ? false : undefined,
      refreshInterval: authoringDashboardRefreshInterval,
    },
  );
  if (
    snapshot.status === 'unauthenticated'
    || (initialActive && initial.kind === 'unauthenticated')
  ) {
    return (
      <DataFailure
        error={new WorkshopDataError('http', 'Authentication required', 401)}
        forbiddenDescription={translateCopy("authoringdashboarddata.thisAccountCannotUseTheCreationCenter")}
        forbiddenTitle={translateCopy("authoringdashboarddata.thisAccountDoesNotHaveCreationPermissions")}
        onRetry={mutate}
        returnTo="/workshop/dashboard"
        scopeLabel={translateCopy("authoringdashboard.creationCenter")}
      />
    );
  }

  if (isLoading && !data) {
    return (
      <StatePanel
        eyebrow={translateCopy("authoringdashboard.creationCenter")}
        title={translateCopy("authoringdashboarddata.loadingYourWorks")}
        description={translateCopy("authoringdashboarddata.loadingDraftsReviewsAndPublicationStatus")}
      />
    );
  }

  if (!data || shouldWithdrawWorkshopData(error)) {
    return (
      <DataFailure
        error={error}
        forbiddenDescription={translateCopy("authoringdashboarddata.thisAccountCannotUseTheCreationCenter")}
        forbiddenTitle={translateCopy("authoringdashboarddata.thisAccountDoesNotHaveCreationPermissions")}
        onRetry={mutate}
        returnTo="/workshop/dashboard"
        scopeLabel={translateCopy("authoringdashboard.creationCenter")}
      />
    );
  }

  return (
    <StaleData
      error={error}
      description={translateCopy("authoringdashboarddata.thisRefreshFailedYouCanViewWorksButCreation")}
      legend={translateCopy("authoringdashboarddata.outdatedCreationDataRelatedActionsArePaused")}
      onRetry={mutate}
    >
      <AuthoringDashboard actionsDisabled={Boolean(error)} dashboard={data} />
    </StaleData>
  );
}
