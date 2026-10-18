'use client';

import { Button } from '@daoyuan/ui/button';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

import styles from './workshop-preview-panel.module.css';

export interface WorkshopPreviewActionsProps {
  preview: WorkshopPreviewContextValue;
  busy?: boolean;
}

export function WorkshopPreviewActions({
  preview,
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
    <section aria-label="预览操作" className={styles.previewActions}>
      <div className={styles.previewActions__buttons}>
        {canRepair ? (
          <Button
            disabled={mutationDisabled}
            onClick={() => void actions.repair()}
            size="sm"
            type="button"
          >
            尝试自动处理
          </Button>
        ) : null}
        {state.undoDepth > 0 ? (
          <Button
            disabled={mutationDisabled}
            onClick={() => void actions.undo()}
            size="sm"
            type="button"
            variant="outline"
          >
            撤销调整
          </Button>
        ) : null}
      </div>
      {state.undoDepth > 0 ? <span>可撤销 {state.undoDepth} 次</span> : null}
    </section>
  );
}
