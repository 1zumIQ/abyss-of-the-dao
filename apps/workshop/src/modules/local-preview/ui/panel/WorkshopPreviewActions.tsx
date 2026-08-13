'use client';

import { useEffect, useRef, useState } from 'react';

import { Button } from '@daoyuan/ui/button';
import { RotateCcw } from 'lucide-react';

import type {
  WorkshopPreviewContextValue,
  WorkshopPreviewRepairOutcome,
} from '@/modules/local-preview/ui/session';

import styles from './workshop-preview-panel.module.css';

const REPAIR_FEEDBACK_MILLISECONDS = 5_000;

const repairFeedbackCopy: Readonly<Record<
  Exclude<WorkshopPreviewRepairOutcome, 'failed'>,
  string
>> = {
  applied: '已自动调整。',
  unchanged: '已尝试自动处理，未发现可调整的内容。',
};

export interface WorkshopPreviewActionsProps {
  preview: WorkshopPreviewContextValue;
  /** 裸变体:去掉边框/背景/内边距,内联进页头等动作行;dock 内保持条状 chrome。 */
  bare?: boolean;
  busy?: boolean;
}

export function WorkshopPreviewActions({
  preview,
  bare = false,
  busy = false,
}: WorkshopPreviewActionsProps) {
  const { actions, state } = preview;
  const stableVerdict = state.projection.graph.verdict;
  // 求解输入不变时确定性重算结果不变:verdict 判定(含不可满足)下重试必然
  // 空转,隐藏按钮;仅求解未完成或文档未拉全时重试才可能改变结果。
  const canRepair = state.card?.status === 'exact'
    && stableVerdict.status === 'no-verdict'
    && (
      stableVerdict.reason === 'resolution-incomplete'
      || stableVerdict.reason === 'closure-incomplete'
    );
  const [repairFeedback, setRepairFeedback] = useState<
    Exclude<WorkshopPreviewRepairOutcome, 'failed'> | null
  >(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
    }
  }, []);

  if (!canRepair && state.undoDepth === 0) return null;

  const mutationDisabled = busy
    || state.readOnly
    || state.analysis.status === 'checking';

  return (
    <section
      aria-label="预览操作"
      className={styles.previewActions}
      data-variant={bare ? 'bare' : undefined}
    >
      <div className={styles.previewActions__buttons}>
        {canRepair ? (
          <Button
            disabled={mutationDisabled}
            onClick={() => {
              void actions.repair().then((outcome) => {
                if (outcome === 'failed') return;
                if (feedbackTimerRef.current !== null) {
                  clearTimeout(feedbackTimerRef.current);
                }
                setRepairFeedback(outcome);
                feedbackTimerRef.current = setTimeout(() => {
                  setRepairFeedback(null);
                }, REPAIR_FEEDBACK_MILLISECONDS);
              });
            }}
            type="button"
            variant="outline"
          >
            尝试自动处理
          </Button>
        ) : null}
        {state.undoDepth > 0 ? (
          <Button
            aria-label={`撤销调整，可撤销 ${state.undoDepth} 次`}
            className={styles.undoButton}
            disabled={mutationDisabled}
            onClick={() => void actions.undo()}
            size="icon"
            title="撤销调整"
            type="button"
            variant="outline"
          >
            <RotateCcw aria-hidden="true" />
            <span aria-hidden="true" className={styles.undoButton__badge}>
              {state.undoDepth}
            </span>
          </Button>
        ) : null}
      </div>
      {repairFeedback ? (
        <p className={styles.previewActions__feedback} role="status">
          {repairFeedbackCopy[repairFeedback]}
        </p>
      ) : null}
    </section>
  );
}
