'use client';

import {
  shouldWithdrawWorkshopData,
} from '@/modules/client-data';
import { PublicationStatus } from '@/modules/review/ui/display/PublicationStatus';
import { ReviewPage } from '@/modules/review/ui/review-page';
import { PublicationRetry } from '@/modules/review/ui/client/publication-retry';
import {
  ReviewDataFailure,
  ReviewStaleData,
} from '@/modules/review/ui/client/review-data-failure';
import { StatePanel } from '@/modules/shell/static-ui/StatePanel';

import { useReviewPublication } from './hooks';
import { reviewPublicationPagePath } from '@/modules/review/ui/routes';

export function ReviewPublicationData({
  releasePublicationId,
}: Readonly<{ releasePublicationId: string }>) {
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
      lead="批准后会生成独立的发布任务；这里展示它的执行进度与历史。"
      title={data
        ? `发布记录 ${data.packageId}@${data.version}`
        : '发布记录'}
    >
      {data ? (
        <ReviewStaleData active={Boolean(error)} error={error} onRetry={mutate}>
          <PublicationStatus publication={data}>
            {data.canRetry ? (
              <PublicationRetry
                disabled={Boolean(error)}
                key={data.attempts.at(-1)?.attemptId ?? 'unattempted'}
                releasePublicationId={data.releasePublicationId}
                targetLabel={`${data.packageId}@${
                  data.version
                }（发布 ${data.releasePublicationId}）`}
              />
            ) : null}
          </PublicationStatus>
        </ReviewStaleData>
      ) : (
        <StatePanel
          eyebrow="发布记录"
          title="正在读取发布状态…"
          description="正在加载发布状态与执行记录。"
        />
      )}
    </ReviewPage>
  );
}
