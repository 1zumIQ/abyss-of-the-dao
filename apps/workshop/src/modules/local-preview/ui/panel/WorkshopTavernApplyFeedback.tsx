'use client';

import { Button } from '@daoyuan/ui/button';
import { X } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';

import styles from './workshop-preview-panel.module.css';

/** One operation-owned notice outside both the page flow and the dock's clipping. */
export function WorkshopTavernApplyFeedback({ preview }: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const { operation } = preview.tavern;
  const [dismissedError, setDismissedError] = useState<typeof operation | null>(null);
  const failed = operation.status === 'failed';
  const message = failed
    ? operation.message
    : operation.status === 'prepared'
      ? `${preview.state.projection.diff.summary.accessibleText}；已锁定本次预览，确认后会应用以上调整`
      : operation.status === 'applying'
        ? operation.state?.state === 'mutating'
          ? '正在写入 SillyTavern，请勿关闭'
          : operation.state?.state === 'verifying'
            ? '正在核对 SillyTavern 写入结果'
            : '正在重新检查本地状态'
        : null;

  if (!message || (failed && dismissedError === operation) || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div className={styles.applyFeedback}>
      <WorkshopNotice
        tone={failed ? 'warning' : 'info'}
      >
        <span
          aria-atomic="true"
          aria-label="SillyTavern 应用状态"
          className={failed ? styles.applyFeedback__errorMessage : undefined}
          role={failed ? 'alert' : 'status'}
        >
          {message}
        </span>
      </WorkshopNotice>
      {failed ? (
        <Button
          aria-label="关闭应用提示"
          className={styles.applyFeedback__dismiss}
          onClick={() => setDismissedError(operation)}
          size="icon"
          title="关闭应用提示"
          type="button"
          variant="ghost"
        >
          <X aria-hidden="true" />
        </Button>
      ) : null}
    </div>,
    document.body,
  );
}
