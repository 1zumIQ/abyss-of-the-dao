'use client';

import { WorkshopRouteError } from '@/modules/shell/ui/WorkshopRouteError';

import './globals.css';

export default function WorkshopGlobalError({
  error,
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  return (
    <html lang="zh-CN">
      <body>
        <WorkshopRouteError
          title="创意工坊暂时不可用"
          description="页面没有完成加载。请稍后重新尝试。"
          actionLabel="重新尝试"
          retry={reset}
          error={error}
          subsystem="observability"
          operation="render_root"
        />
      </body>
    </html>
  );
}
