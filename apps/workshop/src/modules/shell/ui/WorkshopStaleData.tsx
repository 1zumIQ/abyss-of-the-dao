'use client';

import { Button } from '@daoyuan/ui/button';
import { useId, type ReactNode } from 'react';

import { WorkshopNotice } from './WorkshopNotice';

export function WorkshopStaleData({
  active = true,
  children,
  description = '本次刷新失败。为避免基于过期状态操作，相关表单已暂停。',
  legend = '过期数据；相关操作已暂停',
  onRetry,
}: Readonly<{
  active?: boolean;
  children: ReactNode;
  description?: string;
  legend?: string;
  onRetry: () => void | Promise<unknown>;
}>) {
  const descriptionId = useId();
  return (
    <>
      {active ? (
        <div id={descriptionId}>
          <WorkshopNotice
            action={(
              <Button onClick={() => { void onRetry(); }} type="button" variant="outline">
                重新读取最新状态
              </Button>
            )}
            role="alert"
            title="当前显示的是上次成功读取的数据"
            tone="warning"
          >
            {description}
          </WorkshopNotice>
        </div>
      ) : null}
      <fieldset
        aria-describedby={active ? descriptionId : undefined}
        aria-disabled={active || undefined}
        className={active ? 'c-workshop-stale-data' : undefined}
        disabled={active}
        inert={active || undefined}
      >
        <legend className="sr-only">{legend}</legend>
        {children}
      </fieldset>
    </>
  );
}
