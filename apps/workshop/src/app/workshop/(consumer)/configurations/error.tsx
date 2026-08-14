'use client';

import { WorkshopRouteError } from '@/modules/shell/ui';

export default function ConfigurationError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset(): void;
}>) {
  return (
    <WorkshopRouteError
      title="本地预览暂时无法显示"
      description="可以重新尝试加载，当前选择和调整会保留。"
      actionLabel="重新尝试"
      retry={reset}
      error={error}
      subsystem="session"
      operation="render_configurations"
    />
  );
}
