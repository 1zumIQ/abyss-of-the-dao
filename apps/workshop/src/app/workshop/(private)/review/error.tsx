'use client';

import { WorkshopRouteError } from '@/modules/shell/ui/WorkshopRouteError';

export default function WorkshopReviewError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  return (
    <WorkshopRouteError
      title="审核数据暂时不可用"
      description="未对提交或发布任务执行任何变更。请稍后重试；如果问题持续存在，请保留当前页面地址。"
      actionLabel="重新读取"
      retry={reset}
      error={error}
      subsystem="review"
      operation="render_review"
    />
  );
}
