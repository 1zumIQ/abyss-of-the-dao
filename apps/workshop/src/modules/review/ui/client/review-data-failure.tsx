'use client';

import { publicPageRoute } from '@/platform/navigation/public-page-route';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/client/messages';


import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { workshopDataAccessKind } from '@/modules/client-data';
import {
  WorkshopDataFailure,
} from '@/modules/shell/ui/WorkshopDataFailure';
import {
  WorkshopStaleData,
} from '@/modules/shell/ui/WorkshopStaleData';
import type { ReactNode } from 'react';

export function ReviewDataFailure({
  error,
  notFoundWhenMissing = false,
  onRetry,
  returnTo,
  scopeLabel,
  fallbackTitle,
  contextDescription,
}: Readonly<{
  error: unknown;
  notFoundWhenMissing?: boolean;
  onRetry: () => void | Promise<unknown>;
  returnTo: string;
  scopeLabel?: string;
  fallbackTitle?: string;
  contextDescription?: string;
}>) {
  const translateCopy = useTranslations(messages);
  if (
    notFoundWhenMissing
    && workshopDataAccessKind(error) === 'not_found'
  ) notFound();
  return (
    <WorkshopDataFailure
      error={error}
      fallbackTitle={fallbackTitle}
      contextDescription={contextDescription}
      forbiddenActions={(
        <Button asChild variant="outline">
          <Link href={publicPageRoute('/workshop')}>{translateCopy("reviewdatafailure.returnToWorkshop")}</Link>
        </Button>
      )}
      forbiddenDescription={translateCopy("reviewdatafailure.communityModsRequireReviewerOrAdministratorPermissionsOnlyAdministrators")}
      forbiddenTitle={translateCopy("reviewdatafailure.thisAccountDoesNotHaveReviewPermissions")}
      onRetry={onRetry}
      returnTo={returnTo}
      scopeLabel={scopeLabel ?? translateCopy("reviewdatafailure.reviewDesk")}
    />
  );
}

export function ReviewStaleData({
  active = true,
  children,
  error,
  onRetry,
}: Readonly<{
  active?: boolean;
  children: ReactNode;
  error?: unknown;
  onRetry: () => void | Promise<unknown>;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <WorkshopStaleData
      error={error}
      active={active}
      description={translateCopy("reviewstaledata.thisRefreshFailedClaimingDecisionsAndPublicationRetriesAre")}
      legend={translateCopy("reviewstaledata.outdatedReviewDataActionsPaused")}
      onRetry={onRetry}
    >
      {children}
    </WorkshopStaleData>
  );
}
