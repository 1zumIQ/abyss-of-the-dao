'use client';

import { Button } from '@daoyuan/ui/button';
import { X } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';
import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';

import styles from './workshop-preview-panel.module.css';

/** One operation-owned notice outside both the page flow and the dock's clipping. */
export function WorkshopTavernApplyFeedback({ preview }: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const { operation } = preview.tavern;
  const feedbackRef = useRef<HTMLDivElement>(null);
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

  useLayoutEffect(() => {
    const feedback = feedbackRef.current;
    if (!feedback) return;
    const headerSelector = '.c-workshop-header, .c-mobile-topbar, .c-page-head';
    let headers = document.querySelectorAll<HTMLElement>(headerSelector);
    const positionBelowHeaders = () => {
      const bottom = Math.max(0, ...Array.from(headers, (header) => (
        header.getBoundingClientRect().bottom
      )));
      feedback.style.setProperty('--workshop-feedback-header-bottom', `${bottom}px`);
    };
    positionBelowHeaders();
    const observer = typeof ResizeObserver === 'undefined'
      ? undefined
      : new ResizeObserver(positionBelowHeaders);
    headers.forEach((header) => observer?.observe(header, { box: 'border-box' }));
    // The floating preview can survive navigation while the page header is replaced.
    const mutations = new MutationObserver((records) => {
      const headersChanged = records.some((record) => (
        [...record.addedNodes, ...record.removedNodes].some((node) => (
          node instanceof Element
          && (node.matches(headerSelector) || node.querySelector(headerSelector))
        ))
      ));
      if (!headersChanged) return;
      observer?.disconnect();
      headers = document.querySelectorAll<HTMLElement>(headerSelector);
      headers.forEach((header) => observer?.observe(header, { box: 'border-box' }));
      positionBelowHeaders();
    });
    mutations.observe(document.body, { childList: true, subtree: true });
    window.addEventListener('resize', positionBelowHeaders);
    window.addEventListener('scroll', positionBelowHeaders, { passive: true });
    return () => {
      observer?.disconnect();
      mutations.disconnect();
      window.removeEventListener('resize', positionBelowHeaders);
      window.removeEventListener('scroll', positionBelowHeaders);
    };
  }, [dismissedOperation, message, operation]);

  if (!message || dismissedOperation === operation || typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <div className={styles.applyFeedback} ref={feedbackRef}>
      <WorkshopNotice
        tone={failed ? 'warning' : 'info'}
      >
        <span
          aria-atomic="true"
          aria-label="SillyTavern 应用状态"
          className={styles.applyFeedback__message}
          role={failed ? 'alert' : 'status'}
        >
          {message}
        </span>
        {operation.status === 'failed' && operation.diagnostic ? <WorkshopFailureDetails {...operation.diagnostic} /> : null}
      </WorkshopNotice>
      <Button
        aria-label="关闭应用提示"
        className={styles.applyFeedback__dismiss}
        onClick={() => setDismissedOperation(operation)}
        size="icon"
        title="关闭应用提示"
        type="button"
        variant="ghost"
      >
        <X aria-hidden="true" />
      </Button>
    </div>,
    document.body,
  );
}
