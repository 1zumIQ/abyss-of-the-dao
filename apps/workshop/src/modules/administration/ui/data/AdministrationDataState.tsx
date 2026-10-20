'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/data/messages';


import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import {
  shouldWithdrawWorkshopData,
  workshopDataAccessKind,
} from '@/modules/client-data';
import { StatePanel } from '@daoyuan/ui/state-panel';
import {
  WorkshopDataFailure,
  WorkshopStaleData,
} from '@/modules/shell/ui';
import { AdministrationReturnActions } from '../admin-page';

/**
 * Owns every administration read's lifecycle: an access failure withdraws
 * cached data, cached data stays mounted with actions paused while a refresh
 * fails, a failure without data replaces the content, and otherwise the
 * loading panel shows.
 */
export function AdministrationDataState<Data>({
  children,
  loadingDescription,
  loadingTitle,
  notFoundWhenMissing,
  returnTo,
  state,
}: Readonly<{
  children: (data: Data, actionsDisabled: boolean) => ReactNode;
  loadingDescription: string;
  loadingTitle: string;
  notFoundWhenMissing?: boolean;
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
        notFoundWhenMissing={notFoundWhenMissing}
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
        notFoundWhenMissing={notFoundWhenMissing}
        reset={reset}
        returnTo={returnTo}
      />
    );
  }
  return (
    <AdministrationDataLoading
      description={loadingDescription}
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
    <WorkshopStaleData
      error={error}
      description={translateCopy("administrationstaledata.thisRefreshFailedAllAdministrationFormsArePausedTo")}
      legend={translateCopy("administrationstaledata.outdatedAdministrationDataActionsPaused")}
      onRetry={reset}
    >
      {children}
    </WorkshopStaleData>
  );
}

export function AdministrationDataFailure({
  error,
  notFoundWhenMissing = false,
  reset,
  returnTo,
}: Readonly<{
  error: unknown;
  notFoundWhenMissing?: boolean;
  reset: () => void;
  returnTo: string;
}>) {
  const translateCopy = useTranslations(messages);
  if (
    notFoundWhenMissing
    && workshopDataAccessKind(error) === 'not_found'
  ) notFound();
  return (
    <WorkshopDataFailure
      error={error}
      forbiddenActions={<AdministrationReturnActions />}
      forbiddenDescription={translateCopy("administrationdatafailure.administrationIsAvailableOnlyToAccountsWithAdministratorPermissions")}
      forbiddenTitle={translateCopy("administrationdatafailure.thisAccountDoesNotHaveAdministratorPermissions")}
      onRetry={reset}
      returnTo={returnTo}
      scopeLabel={translateCopy("administrationdatafailure.administration")}
    />
  );
}

function AdministrationDataLoading({
  description,
  title,
}: Readonly<{ description: string; title: string }>) {
  const translateCopy = useTranslations(messages);
  return (
    <StatePanel
      eyebrow={translateCopy("administrationdataloading.administrationArea")}
      title={title}
      description={description}
    />
  );
}
