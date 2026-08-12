'use client';

import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import { workshopDataAccessKind } from '@/modules/client-data';
import {
  StatePanel,
  WorkshopDataFailure,
  WorkshopStaleData,
} from '@/modules/shell/ui';

export function AdministrationStaleData({
  children,
  reset,
}: Readonly<{
  children: ReactNode;
  error: unknown;
  reset: () => void;
}>) {
  return (
    <WorkshopStaleData
      description="本次刷新失败。为避免基于过期状态操作，所有管理表单已暂停。"
      legend="过期管理数据；操作已暂停"
      onRetry={reset}
    >
      {children}
    </WorkshopStaleData>
  );
}

export function AdministrationDataFailure({
  error,
  reset,
  returnTo,
}: Readonly<{
  error: unknown;
  reset: () => void;
  returnTo: string;
}>) {
  if (workshopDataAccessKind(error) === 'not_found') notFound();
  return (
    <WorkshopDataFailure
      error={error}
      forbiddenActions={(
        <>
          <Button asChild>
            <Link href="/workshop/dashboard">返回创作中心</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/workshop">返回公开目录</Link>
          </Button>
        </>
      )}
      forbiddenDescription="管理中心仅对已授予管理员权限的账号开放。你仍可以继续创作，或浏览公开目录。"
      forbiddenTitle="当前账号没有管理权限"
      onRetry={reset}
      returnTo={returnTo}
      scopeLabel="管理中心"
    />
  );
}

export function AdministrationDataLoading({
  description,
  title,
}: Readonly<{ description: string; title: string }>) {
  return (
    <StatePanel
      eyebrow="管理区"
      title={title}
      description={description}
    />
  );
}
