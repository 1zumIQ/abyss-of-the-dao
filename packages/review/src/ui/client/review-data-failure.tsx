'use client';

import { publicPageRoute } from '@daoyuan/workshop-client/navigation';

import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Button } from '@daoyuan/ui/button';
import { ReturnLink } from '@daoyuan/workshop-client/shell/ReturnLink';
import {
  DataFailure,
} from '@daoyuan/workshop-client/shell/DataFailure';
import {
  StaleData,
} from '@daoyuan/workshop-client/shell/StaleData';
import type { ReactNode } from 'react';

/** A failed review read with the shared failure states and review copy for a missing permission. */
export function ReviewDataFailure({
  error,
  onRetry,
  returnTo,
  scopeLabel,
  fallbackTitle,
  contextDescription,
}: Readonly<{
  error: unknown;
  onRetry: () => void | Promise<unknown>;
  returnTo: string;
  scopeLabel?: string;
  fallbackTitle?: string;
  contextDescription?: string;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <DataFailure
      error={error}
      fallbackTitle={fallbackTitle}
      contextDescription={contextDescription}
      forbiddenActions={(
        <Button asChild variant="outline">
          <ReturnLink href={publicPageRoute('/workshop')}>{translateCopy("reviewdatafailure.returnToWorkshop")}</ReturnLink>
        </Button>
      )}
      forbiddenDescription={translateCopy("reviewdatafailure.communityModsRequireReviewerOrAdministratorPermissionsOnlyAdministrators")}
      forbiddenTitle={translateCopy("reviewdatafailure.thisAccountDoesNotHaveReviewPermissions")}
      onRetry={onRetry}
      // A section or Diff that failed stands beside the reviewer's unsaved decision.
      preserveDocument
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
    <StaleData
      error={error}
      description={translateCopy("reviewstaledata.thisRefreshFailedClaimingDecisionsAndPublicationRetriesAre")}
      legend={translateCopy("reviewstaledata.outdatedReviewDataActionsPaused")}
      onRetry={onRetry}
    >
      {children}
    </StaleData>
  );
}
