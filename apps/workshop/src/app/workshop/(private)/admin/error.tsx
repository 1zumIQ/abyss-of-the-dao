'use client';

import { WorkshopRouteError } from '@/modules/shell/ui';

export default function WorkshopAdministrationError({
  error,
  reset,
}: Readonly<{ error: Error & { digest?: string }; reset: () => void }>) {
  return (
    <WorkshopRouteError
      title="管理区暂时不可用"
      description="管理数据暂时不可用；没有向浏览器返回数据库、身份或配置细节。"
      actionLabel="重新读取"
      retry={reset}
      error={error}
      subsystem="administration"
      operation="render_administration"
    />
  );
}
