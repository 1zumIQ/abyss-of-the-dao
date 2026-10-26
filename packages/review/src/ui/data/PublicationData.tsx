'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import {
  shouldWithdrawWorkshopData,
} from '@daoyuan/workshop-client/data';
import { PublicationStatus } from '@daoyuan/review/ui/display/PublicationStatus';
import { ReviewPage } from '@daoyuan/review/ui/review-page';
import { PublicationRetry } from '@daoyuan/review/ui/client/publication-retry';
import {
  ReviewDataFailure,
  ReviewStaleData,
} from '@daoyuan/review/ui/client/review-data-failure';
import { StatePanel } from '@daoyuan/ui/state-panel';

import { useReviewPublication } from './hooks';
import { reviewPublicationPagePath } from '@daoyuan/review/ui/routes';

export function PublicationData({
  releasePublicationId,
}: Readonly<{ releasePublicationId: string }>) {
  const translateCopy = useTranslations(messages);
  const {
    data,
    error,
    isLoading,
    mutate,
  } = useReviewPublication(releasePublicationId);

  if (error && (shouldWithdrawWorkshopData(error) || !data)) {
    return <ReviewDataFailure
      error={error}
      notFoundWhenMissing
      onRetry={mutate}
      returnTo={reviewPublicationPagePath(releasePublicationId)}
    />;
  }

  return (
    <ReviewPage
      busy={isLoading}
      lead={translateCopy("reviewpublicationdata.approvalCreatesASeparatePublicationTaskViewItsProgress")}
      title={data
        ? translateCopy("reviewpublicationdata.publicationRecord", { value1: String(data.packageId), value2: String(data.version) })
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
                targetLabel={translateCopy("reviewpublicationdata.publication", { value1: String(data.packageId), value2: String(data.version), value3: String(data.releasePublicationId) })}
              />
            ) : null}
          </PublicationStatus>
        </ReviewStaleData>
      ) : (
        <StatePanel
          eyebrow={translateCopy("publicationRecord2")}
          title={translateCopy("reviewpublicationdata.loadingPublicationStatus")}
          description={translateCopy("reviewpublicationdata.loadingPublicationStatusAndExecutionRecords")}
        />
      )}
    </ReviewPage>
  );
}
