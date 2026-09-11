'use client';

import { useId, type ReactNode } from 'react';

import { FeedbackStatus } from '@daoyuan/ui/feedback';

import { RefreshActionButton } from './RefreshActionButton';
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

  return (
    <>
      <div className="c-workshop-stale-data__status">
        <FeedbackStatus
          label="过期数据"
          message={active ? description : null}
          summary="操作已暂停 · 数据已过期"
          tone="warning"
          descriptionId={descriptionId}
        >
          {error instanceof WorkshopDataError ? <WorkshopFailureDetails failureId={error.failureId} code={error.code} /> : null}
        </FeedbackStatus>
        <div className="c-workshop-stale-data__retry">
          {active ? <RefreshActionButton label="重新读取最新状态" size="icon-sm" onClick={onRetry} /> : null}
        </div>
      </div>
      <fieldset
        aria-describedby={active ? descriptionId : undefined}
        aria-disabled={active || undefined}
        className="c-workshop-stale-data"
        disabled={active}
        inert={active}
      >
        <legend className="sr-only">{active ? legend : null}</legend>
        {children}
      </fieldset>
    </>
  );
}
