'use client';

import { useId, type ReactNode } from 'react';

import { RefreshActionButton } from './RefreshActionButton';
import { WorkshopNotice } from './WorkshopNotice';
import { WorkshopFailureDetails } from './WorkshopFailureDetails';
import { WorkshopDataError } from '@/modules/client-data';

export function WorkshopStaleData({
  active = true,
  children,
  error,
  description = '本次刷新失败。为避免基于过期状态操作，相关表单已暂停。',
  legend = '过期数据；相关操作已暂停',
  onRetry,
}: Readonly<{
  active?: boolean;
  children: ReactNode;
  error?: unknown;
  description?: string;
  legend?: string;
  onRetry: () => void | Promise<unknown>;
}>) {
  const descriptionId = useId();
  if (!active) return children;

  return (
    <>
      <div id={descriptionId}>
        <WorkshopNotice
          action={(
            <RefreshActionButton
              label="重新读取最新状态"
              onClick={onRetry}
            />
          )}
          role="alert"
          title="当前显示的是上次成功读取的数据"
          tone="warning"
        >
          {description}
          {error instanceof WorkshopDataError ? <WorkshopFailureDetails failureId={error.failureId} code={error.code} /> : null}
        </WorkshopNotice>
      </div>
      <fieldset
        aria-describedby={descriptionId}
        aria-disabled="true"
        className="c-workshop-stale-data"
        disabled
        inert
      >
        <legend className="sr-only">{legend}</legend>
        {children}
      </fieldset>
    </>
  );
}
