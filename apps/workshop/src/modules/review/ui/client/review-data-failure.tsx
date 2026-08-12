'use client';

import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { workshopDataAccessKind } from '@/modules/client-data';
import { WorkshopDataFailure } from '@/modules/shell/ui';

export function ReviewDataFailure({
  error,
  onRetry,
  returnTo,
}: Readonly<{
  error: unknown;
  onRetry: () => void | Promise<unknown>;
  returnTo: string;
}>) {
  if (workshopDataAccessKind(error) === 'not_found') notFound();
  return (
    <div className="l-container c-review-page">
      <WorkshopDataFailure
        error={error}
        forbiddenActions={(
          <Button asChild variant="outline">
            <Link href="/workshop">返回 Workshop</Link>
          </Button>
        )}
        forbiddenDescription="社区 MOD 需要 moderator 或 admin；官方 DLC 仅限当前有效的 admin。"
        forbiddenTitle="当前账号没有审核权限"
        onRetry={onRetry}
        returnTo={returnTo}
        scopeLabel="审核工作台"
      />
    </div>
  );
}
