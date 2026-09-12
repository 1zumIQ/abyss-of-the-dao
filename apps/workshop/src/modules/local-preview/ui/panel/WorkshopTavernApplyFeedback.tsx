'use client';

import { useState } from 'react';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';
import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';


/** One operation-owned notice outside both the page flow and the dock's clipping. */
export function WorkshopTavernApplyFeedback({ preview }: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const { operation } = preview.tavern;
  const [dismissedOperation, setDismissedOperation] = useState<typeof operation | null>(null);
  const failed = operation.status === 'failed';
  const message = failed
    ? operation.message
    : operation.status === 'prepared'
      ? `${preview.state.projection.diff.summary.accessibleText}；已锁定本次预览，确认后会应用以上调整`
      : operation.status === 'applying'
        ? operation.state?.state === 'mutating'
          ? '正在写入 SillyTavern，请保持酒馆打开'
          : operation.state?.state === 'verifying'
            ? '正在核对 SillyTavern 写入结果'
            : '正在重新检查本地状态'
        : null;

  if (!message || dismissedOperation === operation) {
    return null;
  }

  return (
    <WorkshopNotice
      floating
      label="SillyTavern 应用状态"
      role={failed ? 'alert' : 'status'}
      tone={failed ? 'warning' : 'info'}
      onDismiss={() => setDismissedOperation(operation)}
      dismissLabel="关闭应用提示"
    >
      {message}
      {operation.status === 'failed' && operation.diagnostic ? <WorkshopFailureDetails {...operation.diagnostic} /> : null}
    </WorkshopNotice>
  );
}
