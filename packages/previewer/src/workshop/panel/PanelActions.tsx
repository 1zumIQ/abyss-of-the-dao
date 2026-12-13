'use client';

import * as Effect from 'effect/Effect';

import { awaitPort } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';

import { Button } from '@daoyuan/ui/button';
import { RotateCcw, Undo2, WandSparkles } from 'lucide-react';

import type {
  WorkshopPreviewContextValue,
  WorkshopPreviewRepairOutcome,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

import styles from './workshop-preview-panel.module.css';

export interface PanelActionsProps {
  preview: WorkshopPreviewContextValue;
  /** Bare variant removes borders, background, and padding for inline header actions. */
  bare?: boolean;
  busy?: boolean;
  /** Auto-resolve alone, as a small primary button: the phone Checks tab's action. Undo and Reset live elsewhere. */
  repairOnly?: boolean;
  /**
 * Render automatic resolution feedback in the existing status row, temporarily replacing ordinary content. The
 * action row carries no message and feedback does not change layout height.
 */
  onRepairFeedback(outcome: WorkshopPreviewRepairOutcome): void;
}

export function PanelActions({
  preview,
  bare = false,
  busy = false,
  repairOnly = false,
  onRepairFeedback,
}: PanelActionsProps) {
  const t = useTranslations(localPreviewMessages);
  const { actions, state } = preview;
  const canRepair = state.projection.capabilities.repair;

  if (!canRepair && state.undoDepth === 0) return null;

  const mutationDisabled = busy
    || state.readOnly
    || state.analysis.status === 'checking';

  if (repairOnly) {
    return canRepair ? (
      <Button
        data-action="repair"
        disabled={mutationDisabled}
        onClick={() => {
          void runPromise(Effect.map(awaitPort(actions.repair()), onRepairFeedback));
        }}
        size="sm"
        type="button"
      >
        {t("resolve_automatically")}</Button>
    ) : null;
  }

  return (
    <section
      aria-label={t("preview_actions")}
      className={styles.previewActions}
      data-variant={bare ? 'bare' : undefined}
    >
      <div className={styles.previewActions__buttons}>
        {canRepair ? (
          <Button
            data-action="repair"
            disabled={mutationDisabled}
            onClick={() => {
              void runPromise(Effect.map(awaitPort(actions.repair()), onRepairFeedback));
            }}
            type="button"
            variant="outline"
          >
            <WandSparkles aria-hidden="true" data-icon="inline-start" />
            {t("resolve_automatically")}</Button>
        ) : null}
        {state.undoDepth > 0 ? (
          <Button
            aria-label={t("undo_adjustment_value_undo_steps_available", { value1: state.undoDepth })}
            className={styles.historyButton}
            disabled={mutationDisabled}
            onClick={() => void actions.undo()}
            size="icon"
            title={t("undo_adjustment")}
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
            aria-label={t("reset_all_adjustments_value_changes", { value1: state.undoDepth })}
            className={styles.historyButton}
            disabled={mutationDisabled}
            onClick={() => void actions.resetChanges()}
            size="icon"
            title={t("reset_all_adjustments")}
            type="button"
            variant="outline"
          >
            <RotateCcw aria-hidden="true" data-icon="inline-start" />
          </Button>
        ) : null}
      </div>
    </section>
  );
}
