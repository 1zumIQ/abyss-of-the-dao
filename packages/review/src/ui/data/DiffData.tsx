'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { Maximize2 } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';

import type {
  ReviewDiffMetadataTransportV1,
  ReviewSubmissionDiffTransport,
} from '@daoyuan/review/domain';
import {
  shouldWithdrawWorkshopData,
  workshopDataMismatch,
} from '@daoyuan/workshop-client/data';
import {
  ReviewDiffCompact,
  ReviewDiffCounts,
  ReviewDiffIdentity,
} from '@daoyuan/review/ui/client/ReviewDiffCompact';
import { ReviewSection } from '@daoyuan/review/ui/display/ReviewSection';
import {
  ReviewDataFailure,
} from '@daoyuan/review/ui/client/review-data-failure';
import { StaleData } from '@daoyuan/workshop-client/shell/StaleData';

import { reviewSubmissionPagePath } from '@daoyuan/review/ui/routes';

import { useReviewSubmissionDiff } from './hooks';

function metadataMatches(
  metadata: ReviewDiffMetadataTransportV1,
  diff: ReviewSubmissionDiffTransport,
): boolean {
  return metadata.isInitialRelease === diff.isInitialRelease
    && metadata.currentPackage.id === diff.currentPackage.id
    && metadata.currentPackage.version === diff.currentPackage.version
    && metadata.baselinePackage?.id === diff.baselinePackage?.id
    && metadata.baselinePackage?.version === diff.baselinePackage?.version
    && Object.entries(metadata.summary).every(
      ([key, value]) => diff.summary[key as keyof typeof diff.summary] === value,
    );
}

function DiffSection({ children, metadata }: Readonly<{ children: ReactNode; metadata: ReviewDiffMetadataTransportV1 }>) {
  const translateCopy = useTranslations(messages);
  return (
    <ReviewSection
      actions={<ReviewDiffIdentity diff={metadata} />}
      anchorId="review-section-diff"
      title={translateCopy("reviewdiffdata.versionDiff")}
    >
      {children}
    </ReviewSection>
  );
}

/** The version diff states how much changed, and reads the changes when a reviewer opens it. */
export function DiffData({
  metadata,
  submissionId,
}: Readonly<{
  metadata: ReviewDiffMetadataTransportV1;
  submissionId: string;
}>) {
  const translateCopy = useTranslations(messages);
  const [requested, setRequested] = useState(false);
  const state = useReviewSubmissionDiff(submissionId, requested);
  // One failure per answer, so re-renders keep the reference its details show.
  const mismatch = useMemo(() => state.data === undefined || metadataMatches(metadata, state.data) ? null
    : workshopDataMismatch(
      'The complete diff does not match the review summary.',
      { subsystem: 'review', operation: 'get_submission_diff' },
      { code: 'REVIEW_DATA_INTEGRITY_FAILED' },
    ), [metadata, state.data]);

  if (!requested) {
    return (
      <DiffSection metadata={metadata}>
        <ReviewDiffCounts diff={metadata} />
        <div>
          <Button onClick={() => setRequested(true)} type="button" variant="outline">
            <Maximize2 aria-hidden="true" data-icon="inline-start" />
            {translateCopy("reviewdiffdata.viewCompleteDiff")}</Button>
        </div>
      </DiffSection>
    );
  }

  if (state.error && shouldWithdrawWorkshopData(state.error)) {
    return (
      <ReviewDataFailure
        error={state.error}
        onRetry={state.mutate}
        returnTo={reviewSubmissionPagePath(submissionId, null)}
      />
    );
  }

  if (state.data && mismatch === null) {
    return (
      <StaleData
        error={state.error}
        description={translateCopy("reviewdiffdata.theCompleteDiffCouldNotBeRefreshedShowingThe")}
        legend={translateCopy("reviewdiffdata.outdatedReviewDiffInteractionPaused")}
        onRetry={state.mutate}
        subject={translateCopy("reviewdiffdata.staleSubject")}
      >
        <DiffSection metadata={metadata}>
          <ReviewDiffCompact diff={state.data} submissionId={submissionId} />
        </DiffSection>
      </StaleData>
    );
  }

  if (state.error || mismatch) {
    return (
      <>
        <DiffSection metadata={metadata}><ReviewDiffCounts diff={metadata} /></DiffSection>
        <ReviewDataFailure
          fallbackTitle={translateCopy("reviewerrorview.reviewDataIsTemporarilyUnavailable")}
          contextDescription={translateCopy("reviewerrorview.noSubmissionOrPublicationTaskChangedRetryLaterIf")}
          error={state.error ?? mismatch}
          onRetry={state.mutate}
          returnTo={reviewSubmissionPagePath(submissionId, null)}
        />
      </>
    );
  }

  return (
    <DiffSection metadata={metadata}>
      <ReviewDiffCounts diff={metadata} />
      <div>
        <Button disabled type="button" variant="outline">
          <LoadingIcon data-icon="inline-start" />
          {translateCopy("reviewdiffdata.loading")}</Button>
      </div>
    </DiffSection>
  );
}
