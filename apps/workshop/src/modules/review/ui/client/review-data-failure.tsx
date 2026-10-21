'use client';

import { publicPageRoute } from '@/platform/navigation/public-page-route';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/client/messages';


import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';
import {
  WorkshopDataFailure,
} from '@/modules/shell/ui/WorkshopDataFailure';
import {
  WorkshopStaleData,
} from '@/modules/shell/ui/WorkshopStaleData';
import type { ReactNode } from 'react';

export function ReviewDataFailure({
  error,
  notFoundWhenMissing,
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
  return (
    <WorkshopDataFailure
      error={error}
      notFoundWhenMissing={notFoundWhenMissing}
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
  children,
  error,
  onRetry,
}: Readonly<{
  children: ReactNode;
  error: unknown;
  onRetry: () => void | Promise<unknown>;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <WorkshopStaleData
      error={error}
      description={translateCopy("reviewstaledata.thisRefreshFailedClaimingDecisionsAndPublicationRetriesAre")}
      legend={translateCopy("reviewstaledata.outdatedReviewDataActionsPaused")}
      onRetry={onRetry}
    >
      {children}
    </WorkshopStaleData>
  );
}
