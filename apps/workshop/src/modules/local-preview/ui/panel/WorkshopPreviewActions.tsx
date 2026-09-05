'use client';

import { Button } from '@daoyuan/ui/button';
import type { ReactNode } from 'react';
import { RotateCcw, Undo2, WandSparkles } from 'lucide-react';

import type {
  WorkshopPreviewContextValue,
  WorkshopPreviewRepairOutcome,
} from '@/modules/local-preview/ui/session';

import styles from './workshop-preview-panel.module.css';

export interface WorkshopPreviewActionsProps {
  preview: WorkshopPreviewContextValue;
  applyAction?: ReactNode;
  /** 裸变体:去掉边框/背景/内边距,内联进页头等动作行。 */
  bare?: boolean;
  busy?: boolean;
  /**
   * 「自动处理」结果的反馈通道:容器把它渲染进现有状态行(与常规内容
   * 时分复用同一行),按钮行自身不展示消息,布局高度不受反馈影响。
   */
  onRepairFeedback(outcome: WorkshopPreviewRepairOutcome): void;
}

export function WorkshopPreviewActions({
  preview,
  applyAction,
  bare = false,
  busy = false,
  onRepairFeedback,
}: WorkshopPreviewActionsProps) {
  const { actions, state } = preview;
  const canRepair = state.projection.capabilities.repair;

  if (!canRepair && state.undoDepth === 0 && !applyAction) return null;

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
              void actions.repair().then(onRepairFeedback);
            }}
            type="button"
            variant="outline"
          >
            <WandSparkles aria-hidden="true" data-icon="inline-start" />
            自动处理
          </Button>
        ) : null}
        {state.undoDepth > 0 ? (
          <Button
            aria-label={`撤销调整，可撤销 ${state.undoDepth} 次`}
            className={styles.historyButton}
            disabled={mutationDisabled}
            onClick={() => void actions.undo()}
            size="icon"
            title="撤销调整"
            type="button"
            variant="outline"
          >
            <Undo2 aria-hidden="true" data-icon="inline-start" />
            <span aria-hidden="true" className={styles.historyButton__badge}>
              {state.undoDepth}
            </span>
          </Button>
        ) : null}
        {state.undoDepth > 0 ? (
          <Button
            aria-label={`重置全部调整，共 ${state.undoDepth} 次`}
            className={styles.historyButton}
            disabled={mutationDisabled}
            onClick={() => void actions.resetChanges()}
            size="icon"
            title="重置全部调整"
            type="button"
            variant="outline"
          >
            <RotateCcw aria-hidden="true" data-icon="inline-start" />
          </Button>
        ) : null}
        {applyAction}
      </div>
    </section>
  );
}
