'use client';

import { Button } from '@daoyuan/ui/button';
import { notFound } from 'next/navigation';

import {
  workshopDataAccessKind,
} from '@/modules/client-data';
import { StatePanel } from '@/modules/shell/ui';

import { AdministrationAccessNotice } from '../access-notice';

export function AdministrationDataFailure({
  error,
  reset,
  returnTo,
}: Readonly<{
  error: unknown;
  reset: () => void;
  returnTo: string;
}>) {
  const access = workshopDataAccessKind(error);
  if (access === 'not_found' || access === 'forbidden') notFound();
  if (access === 'authentication') {
    return <AdministrationAccessNotice returnTo={returnTo} />;
  }
  return (
    <StatePanel
      eyebrow="管理区"
      title="管理数据暂时不可用"
      description={error instanceof Error ? error.message : '请稍后重试。'}
      action={(
        <Button type="button" variant="outline" onClick={reset}>
          重新读取
        </Button>
      )}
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
