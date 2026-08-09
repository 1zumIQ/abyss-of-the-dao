'use client';

import { Button } from '@daoyuan/ui/button';
import { notFound } from 'next/navigation';
import { useId, type ReactNode } from 'react';

import {
  workshopDataAccessKind,
} from '@/modules/client-data';
import { StatePanel } from '@/modules/shell/ui';

import {
  AdministrationAccessNotice,
  AdministrationForbiddenNotice,
} from '../access-notice';

export function AdministrationStaleData({
  children,
  error,
  reset,
}: Readonly<{
  children: ReactNode;
  error: unknown;
  reset: () => void;
}>) {
  const descriptionId = useId();
  return (
    <>
      <section
        aria-live="assertive"
        className="c-admin-stale-notice"
        id={descriptionId}
        role="alert"
      >
        <div>
          <strong>当前显示的是上次成功读取的数据</strong>
          <p className="c-admin-stale-notice__description">
            本次刷新失败。为避免基于过期状态操作，所有管理表单已暂停。
            {error instanceof Error ? ` ${error.message}` : ''}
          </p>
        </div>
        <Button onClick={reset} type="button" variant="outline">
          重新读取最新状态
        </Button>
      </section>
      <fieldset
        aria-describedby={descriptionId}
        aria-disabled="true"
        className="c-admin-stale-data"
        disabled
      >
        <legend className="sr-only">过期管理数据；操作已暂停</legend>
        {children}
      </fieldset>
    </>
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
  const access = workshopDataAccessKind(error);
  if (access === 'not_found') notFound();
  if (access === 'forbidden') return <AdministrationForbiddenNotice />;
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
