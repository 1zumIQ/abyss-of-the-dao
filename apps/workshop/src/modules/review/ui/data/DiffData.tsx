'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/data/messages';


import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { Maximize2 } from 'lucide-react';
import { useState } from 'react';

import type {
  ReviewDiffMetadataTransportV1,
} from '@/modules/review/domain';
import {
  shouldWithdrawWorkshopData,
  WorkshopDataError,
} from '@daoyuan/workshop-client/data';
import {
  ReviewDiffCompact,
} from '@/modules/review/ui/client/ReviewDiffCompact';
import {
  DiffSummary,
} from '@/modules/review/ui/display/DiffSummary';
import {
  ReviewDataFailure,
} from '@/modules/review/ui/client/review-data-failure';
import { StaleData } from '@daoyuan/workshop-client/shell/StaleData';

import { useReviewSubmissionDiff } from './hooks';

function metadataMatches(
  metadata: ReviewDiffMetadataTransportV1,
  diff: Parameters<typeof ReviewDiffCompact>[0]['diff'],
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

/** Version diffs show summaries by default and load complete diffs on expansion using the same compact tabs as VersionSubmissionWorkspace. */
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

  if (!requested) {
    return (
      <DiffSummary
        action={(
          <Button onClick={() => setRequested(true)} type="button" variant="outline">
            <Maximize2 aria-hidden="true" data-icon="inline-start" />
            {translateCopy("reviewdiffdata.viewCompleteDiff")}</Button>
        )}
        diff={metadata}
      />
    );
  }

  if (state.error && shouldWithdrawWorkshopData(state.error)) {
    return (
      <ReviewDataFailure
        error={state.error}
        onRetry={state.mutate}
        returnTo={`/workshop/review/submissions/${encodeURIComponent(submissionId)}`}
      />
    );
  }

  if (state.data && metadataMatches(metadata, state.data)) {
    return (
      <StaleData
        error={state.error}
        description={translateCopy("reviewdiffdata.theCompleteDiffCouldNotBeRefreshedShowingThe")}
        legend={translateCopy("reviewdiffdata.outdatedReviewDiffInteractionPaused")}
        onRetry={state.mutate}
      >
        <section
          aria-labelledby="review-diff-title"
          className="c-panel c-review-section"
          id="review-section-diff"
        >
          <div className="c-panel__head c-review-section__head">
            <h2 className="c-panel__title" id="review-diff-title">{translateCopy("reviewdiffdata.versionDiff")}</h2>
          </div>
          <div className="c-panel__body c-review-section__body">
            <ReviewDiffCompact diff={state.data} />
          </div>
        </section>
      </StaleData>
    );
  }

  if (state.error || state.data) {
    return (
      <>
        <DiffSummary diff={metadata} />
        <ReviewDataFailure
          fallbackTitle={translateCopy("reviewerrorview.reviewDataIsTemporarilyUnavailable")}
          contextDescription={translateCopy("reviewerrorview.noSubmissionOrPublicationTaskChangedRetryLaterIf")}
          error={state.error ?? new WorkshopDataError(
            'decode',
            'The complete diff does not match the review summary.',
            null,
            'REVIEW_DATA_INTEGRITY_FAILED',
          )}
          onRetry={state.mutate}
          returnTo={`/workshop/review/submissions/${encodeURIComponent(submissionId)}`}
        />
      </>
    );
  }

  return (
    <DiffSummary
      action={(
        <Button disabled type="button" variant="outline">
          <LoadingIcon data-icon="inline-start" />
          {translateCopy("reviewdiffdata.loading")}</Button>
      )}
      diff={metadata}
    />
  );
}
