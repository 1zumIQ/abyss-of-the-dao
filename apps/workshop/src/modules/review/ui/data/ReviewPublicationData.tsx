'use client';

import {
  shouldWithdrawWorkshopData,
} from '@/modules/client-data';
import {
  PublicationStatus,
  ReviewPage,
} from '@/modules/review/ui';
import {
  PublicationRetry,
  ReviewDataFailure,
  ReviewStaleData,
} from '@/modules/review/ui/client';
import { StatePanel } from '@/modules/shell/ui';

import { useReviewPublication } from './hooks';
import { reviewPublicationPagePath } from './routes';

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
      lead="批准后会生成独立的发布任务;这里展示它的持久化状态与每一次尝试。"
      title={data
        ? `发布记录 ${data.packageId}@${data.version}`
        : '发布记录'}
    >
      {data ? (
        error ? (
          <ReviewStaleData onRetry={mutate}>
            <PublicationStatus publication={data}>
              {data.canRetry ? (
                <PublicationRetry
                  releasePublicationId={data.releasePublicationId}
                  targetLabel={`${data.packageId}@${
                    data.version
                  }（发布 ${data.releasePublicationId}）`}
                />
              ) : null}
            </PublicationStatus>
          </ReviewStaleData>
        ) : (
          <PublicationStatus publication={data}>
            {data.canRetry ? (
              <PublicationRetry
                releasePublicationId={data.releasePublicationId}
                targetLabel={`${data.packageId}@${
                  data.version
                }（发布 ${data.releasePublicationId}）`}
              />
            ) : null}
          </PublicationStatus>
        )
      ) : (
        <StatePanel
          eyebrow="发布记录"
          title="正在读取发布状态…"
          description="正在加载持久化状态与尝试历史。"
        />
      )}
    </ReviewPage>
  );
}
