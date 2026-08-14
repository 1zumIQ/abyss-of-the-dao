'use client';

import { WorkshopRouteError } from '@/modules/shell/ui';

export default function AuthoringDashboardError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  return (
    <WorkshopRouteError
      title="暂时无法打开创作中心"
      description="你的作品没有被修改，只是这次读取失败了。可以重试，或稍后再回来。"
      actionLabel="重试"
      retry={reset}
      error={error}
      subsystem="authoring"
      operation="render_dashboard"
    />
  );
}
