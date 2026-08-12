'use client';

import { WorkshopRouteError } from '@/modules/shell/ui';

export default function CreatePackageError({
  reset,
}: Readonly<{
  error: Error & { digest?: string };
  reset: () => void;
}>) {
  return (
    <WorkshopRouteError
      title="无法打开创建表单"
      description="还没有创建任何内容。可以重试，或稍后再回来。"
      actionLabel="重试"
      retry={reset}
    />
  );
}
