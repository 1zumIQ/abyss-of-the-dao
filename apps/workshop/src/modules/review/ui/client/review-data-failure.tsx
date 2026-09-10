'use client';

import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { workshopDataAccessKind } from '@/modules/client-data';
import {
  WorkshopDataFailure,
} from '@/modules/shell/ui/WorkshopDataFailure';
import {
  WorkshopStaleData,
} from '@/modules/shell/ui/WorkshopStaleData';
import type { ReactNode } from 'react';

export function ReviewDataFailure({
  error,
  notFoundWhenMissing = false,
  onRetry,
  returnTo,
}: Readonly<{
  error: unknown;
  notFoundWhenMissing?: boolean;
  onRetry: () => void | Promise<unknown>;
  returnTo: string;
}>) {
  if (
    notFoundWhenMissing
    && workshopDataAccessKind(error) === 'not_found'
  ) notFound();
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

export function ReviewStaleData({
  active = true,
  children,
  error,
  onRetry,
}: Readonly<{
  active?: boolean;
  children: ReactNode;
  error?: unknown;
  onRetry: () => void | Promise<unknown>;
}>) {
  return (
    <WorkshopStaleData
      error={error}
      active={active}
      description="本次刷新失败。为避免基于过期审核状态操作，领取、决定与发布重试已暂停。"
      legend="过期审核数据；操作已暂停"
      onRetry={onRetry}
    >
      {children}
    </WorkshopStaleData>
  );
}
