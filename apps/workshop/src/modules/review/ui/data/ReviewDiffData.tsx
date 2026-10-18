'use client';

import { Button } from '@daoyuan/ui/button';
import { useState } from 'react';

import type {
  ReviewDiffMetadataTransportV1,
} from '@/modules/review/domain';
import {
  ReviewDiff,
  ReviewDiffSummary,
  ReviewNotice,
} from '@/modules/review/ui';
import {
  ReviewErrorView,
} from '@/modules/review/ui/client';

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
            查看完整差异
          </Button>
        )}
        diff={metadata}
      />
    );
  }

  if (state.data && metadataMatches(metadata, state.data)) {
    return (
      <>
        {state.error ? (
          <ReviewNotice>
            完整差异刷新失败，当前显示上次成功读取的只读结果。
            <Button
              onClick={() => { void state.mutate(); }}
              type="button"
              variant="outline"
            >
              重新读取
            </Button>
          </ReviewNotice>
        ) : null}
        <ReviewDiff diff={state.data} submissionId={submissionId} />
      </>
    );
  }

  if (state.error || state.data) {
    return (
      <>
        <ReviewDiffSummary diff={metadata} />
        <ReviewErrorView
          errorName={state.data
            ? 'ReviewDiffIdentityMismatch'
            : state.error instanceof Error
              ? state.error.name
              : 'ReviewDiffError'}
          reset={() => { void state.mutate(); }}
        />
      </>
    );
  }

  return (
    <ReviewDiffSummary
      action={(
        <Button disabled type="button" variant="outline">
          正在读取完整差异…
        </Button>
      )}
      diff={metadata}
    />
  );
}
