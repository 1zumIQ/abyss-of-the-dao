'use client';

import { WorkshopRouteError } from '@/modules/shell/ui/WorkshopRouteError';

export default function WorkshopError({
  error,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return (
    <WorkshopRouteError
      title="创意工坊暂时无法打开"
      description="公开内容没有丢失。请稍后重试，或先返回《道渊》Wiki。"
      actionLabel="重新载入"
      retry={unstable_retry}
      error={error}
      subsystem="session"
      operation="render_workshop"
    />
  );
}
