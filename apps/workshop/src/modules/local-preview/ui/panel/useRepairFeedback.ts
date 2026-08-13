'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import type { WorkshopPreviewRepairOutcome } from '@/modules/local-preview/ui/session';

const REPAIR_FEEDBACK_MILLISECONDS = 5_000;

const repairFeedbackCopy: Readonly<Record<
  Exclude<WorkshopPreviewRepairOutcome, 'failed'>,
  string
>> = {
  applied: '已自动调整。',
  unchanged: '已尝试自动处理，未发现可调整的内容。',
};

/**
 * 「尝试自动处理」的瞬态结果消息。容器把消息渲染进现有的状态行
 * (workspace 的 setupBar / dock 头的描述行),与常规内容时分复用同一行,
 * 反馈不会在按钮行出现、也不会延伸布局;消息短暂驻留后自动清除。
 * 失败走既有错误横幅,不产生反馈消息。
 */
export function useRepairFeedback() {
  const [message, setMessage] = useState<string | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
    }
  }, []);
  const report = useCallback((outcome: WorkshopPreviewRepairOutcome) => {
    if (outcome === 'failed') return;
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
    }
    setMessage(repairFeedbackCopy[outcome]);
    feedbackTimerRef.current = setTimeout(() => {
      setMessage(null);
    }, REPAIR_FEEDBACK_MILLISECONDS);
  }, []);
  return { message, report };
}
