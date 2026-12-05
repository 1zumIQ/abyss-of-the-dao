'use client';
import { workshopPackageLocalNameOf } from '@daoyuan/content/workshop-identity';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import {
  shouldWithdrawWorkshopData,
} from '@daoyuan/workshop-client/data';
import { PublicationStatus } from '@daoyuan/review/ui/display/PublicationStatus';
import { ReviewPage } from '@daoyuan/review/ui/review-page';
import { PublicationRetry } from '@daoyuan/review/ui/client/publication-retry';
import { PublicationRecovery } from '@daoyuan/review/ui/client/publication-recovery';
import {
  ReviewStaleData,
} from '@daoyuan/review/ui/client/review-data-failure';
import { ManagementLoading } from '@daoyuan/workshop-administration/ui/management-loading';

import { useReviewPublication } from './hooks';
import { ReviewFrameFailure, reviewDeskCrumbs } from './review-frame';
import { reviewPublicationPagePath } from '@daoyuan/review/ui/routes';

export function PublicationData({
  releasePublicationId,
}: Readonly<{ releasePublicationId: string }>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const crumbs = reviewDeskCrumbs(locale);
  const {
    data,
    error,
    isLoading,
    mutate,
  } = useReviewPublication(releasePublicationId);

  if (error && (shouldWithdrawWorkshopData(error) || !data)) {
    return (
      <ReviewPage
        crumbs={crumbs}
        lead={translateCopy("reviewpublicationdata.approvalCreatesASeparatePublicationTaskViewItsProgress")}
        title={translateCopy("publicationRecord2")}
      >
        <ReviewFrameFailure
          error={error}
          missing={{
            title: translateCopy("reviewpublicationdata.thisPublicationRecordCouldNotBeFound"),
            description: translateCopy("reviewpublicationdata.itMayHaveBeenRemovedWithItsWorkOr"),
          }}
          onRetry={mutate}
          returnTo={reviewPublicationPagePath(releasePublicationId)}
        />
      </ReviewPage>
    );
  }

  // A failed publication that Retry refuses failed for good; it recovers only
  // through an explicit restart of the attempt shown here.
  const terminalAttempt = data?.status === 'failed' && !data.canRetry ? data.attempts.at(-1) : undefined;
  const targetLabel = data
    ? translateCopy("reviewpublicationdata.publication", { value1: workshopPackageLocalNameOf(data.packageId), value2: String(data.version), value3: String(data.releasePublicationId) })
    : '';

  return (
    <ReviewPage
      busy={isLoading}
      crumbs={crumbs}
      lead={translateCopy("reviewpublicationdata.approvalCreatesASeparatePublicationTaskViewItsProgress")}
      title={data
        ? translateCopy("reviewpublicationdata.publicationRecord", { value1: workshopPackageLocalNameOf(data.packageId), value2: String(data.version) })
        : translateCopy("publicationRecord2")}
    >
      {data ? (
        <ReviewStaleData error={error} onRetry={mutate}>
          <PublicationStatus publication={data}>
            {data.canRetry ? (
              <PublicationRetry
                disabled={Boolean(error)}
                key={data.attempts.at(-1)?.attemptId ?? 'unattempted'}
                releasePublicationId={data.releasePublicationId}
                targetLabel={targetLabel}
              />
            ) : null}
            {terminalAttempt ? (
              <PublicationRecovery
                disabled={Boolean(error)}
                key={terminalAttempt.attemptId}
                releasePublicationId={data.releasePublicationId}
                targetLabel={targetLabel}
                terminalAttemptId={terminalAttempt.attemptId}
              />
            ) : null}
          </PublicationStatus>
        </ReviewStaleData>
      ) : (
        <ManagementLoading
          description={translateCopy("reviewpublicationdata.loadingPublicationStatusAndExecutionRecords")}
          shape="record"
          title={translateCopy("reviewpublicationdata.loadingPublicationStatus")}
        />
      )}
    </ReviewPage>
  );
}
