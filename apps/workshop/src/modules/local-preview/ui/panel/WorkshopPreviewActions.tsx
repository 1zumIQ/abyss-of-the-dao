'use client';

import { Button } from '@daoyuan/ui/button';
import { RotateCcw } from 'lucide-react';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

import styles from './workshop-preview-panel.module.css';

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
  const canRepair = state.card?.status === 'exact' && (
    stableVerdict.status === 'verdict'
      ? stableVerdict.verdict === 'invalid'
      : stableVerdict.reason === 'resolution-incomplete'
        || stableVerdict.reason === 'closure-incomplete'
  );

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
            onClick={() => void actions.repair()}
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
    </section>
  );
}
