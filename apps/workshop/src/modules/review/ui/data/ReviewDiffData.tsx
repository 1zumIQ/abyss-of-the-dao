'use client';

import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import { Maximize2 } from 'lucide-react';
import { useState } from 'react';

import type {
  ReviewDiffMetadataTransportV1,
} from '@/modules/review/domain';
import {
  shouldWithdrawWorkshopData,
} from '@/modules/client-data';
import { ReviewDiff } from '@/modules/review/ui/display/ReviewDiff';
import {
  ReviewDiffSummary,
} from '@/modules/review/ui/display/ReviewDiffSummary';
import { ReviewErrorView } from '@/modules/review/ui/client/review-error-view';
import {
  ReviewDataFailure,
} from '@/modules/review/ui/client/review-data-failure';
import { WorkshopStaleData } from '@/modules/shell/ui/WorkshopStaleData';

import { useReviewSubmissionDiff } from './hooks';

function metadataMatches(
  metadata: ReviewDiffMetadataTransportV1,
  diff: Parameters<typeof ReviewDiff>[0]['diff'],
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

export function ReviewDiffData({
  metadata,
  submissionId,
}: Readonly<{
  metadata: ReviewDiffMetadataTransportV1;
  submissionId: string;
}>) {
  const [requested, setRequested] = useState(false);
  const state = useReviewSubmissionDiff(submissionId, requested);

  if (!requested) {
    return (
      <ReviewDiffSummary
        action={(
          <Button onClick={() => setRequested(true)} type="button" variant="outline">
            <Maximize2 aria-hidden="true" data-icon="inline-start" />
            查看完整差异
          </Button>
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
    return state.error ? (
      <WorkshopStaleData
        error={state.error}
        description="完整差异刷新失败，当前显示上次成功读取的只读结果。"
        legend="过期审核差异；交互已暂停"
        onRetry={state.mutate}
      >
        <ReviewDiff diff={state.data} submissionId={submissionId} />
      </WorkshopStaleData>
    ) : (
      <ReviewDiff diff={state.data} submissionId={submissionId} />
    );
  }

  if (state.error || state.data) {
    return (
      <>
        <ReviewDiffSummary diff={metadata} />
        <ReviewErrorView
          reset={() => { void state.mutate(); }}
        />
      </>
    );
  }

  return (
    <ReviewDiffSummary
      action={(
        <Button disabled type="button" variant="outline">
          <LoadingIcon data-icon="inline-start" />
          读取中
        </Button>
      )}
      diff={metadata}
    />
  );
}
