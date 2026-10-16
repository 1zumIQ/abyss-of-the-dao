'use client';

import { publicPageRoute } from '@/platform/navigation/public-page-route';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/data/messages';


import { Button } from '@daoyuan/ui/button';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { workshopDataAccessKind } from '@/modules/client-data';
import {
  StatePanel,
  WorkshopDataFailure,
  WorkshopNavigationLink,
  WorkshopStaleData,
} from '@/modules/shell/ui';

export function AdministrationStaleData({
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
      active={Boolean(error)}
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
      forbiddenActions={(
        <>
          <Button asChild>
            <WorkshopNavigationLink href={publicPageRoute('/workshop/dashboard')}>
              {translateCopy("administrationdatafailure.returnToCreationCenter")}</WorkshopNavigationLink>
          </Button>
          <Button asChild variant="outline">
            <WorkshopNavigationLink href={publicPageRoute('/workshop')}>
              {translateCopy("administrationdatafailure.returnToPublicDirectory")}</WorkshopNavigationLink>
          </Button>
        </>
      )}
      forbiddenDescription={translateCopy("administrationdatafailure.administrationIsAvailableOnlyToAccountsWithAdministratorPermissions")}
      forbiddenTitle={translateCopy("administrationdatafailure.thisAccountDoesNotHaveAdministratorPermissions")}
      onRetry={reset}
      returnTo={returnTo}
      scopeLabel={translateCopy("administrationdatafailure.administration")}
    />
  );
}

export function AdministrationDataLoading({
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
