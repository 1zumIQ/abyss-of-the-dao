'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { presentWorkshopTavernActionError } from '@/modules/local-preview/client/tavern-action-error';
import { presentWorkshopPreviewUiMessage } from '@/modules/local-preview/ui/session/failure-messages';
import { tavernSnapshotMessages } from '@/modules/local-preview/ui/panel/tavern-snapshot-messages';

import { useEffect, useState } from 'react';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import { useToast } from '@daoyuan/ui/toast';
import { LocalPreviewCopyFailureButton } from '@/modules/local-preview/ui/session/WorkshopPreviewFailureNotices';

const TAVERN_APPLY_TOAST_ID = 'workshop-tavern-apply';

/** One operation-owned notification outside both the page flow and the dock's clipping. */
export function TavernApplyFeedback({ preview }: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const t = useTranslations(tavernSnapshotMessages);
  const { locale } = useLocale();
  const { showToast, closeToast } = useToast();
  const { operation } = preview.tavern;
  const [dismissedOperation, setDismissedOperation] = useState<typeof operation | null>(null);
  const failed = operation.status === 'failed';
  const diffSummary = preview.state.projection.diff.summary;
  const message = failed
    ? 'error' in operation ? presentWorkshopTavernActionError(operation.action, operation.error, locale) : presentWorkshopPreviewUiMessage(operation.message, locale)
    : operation.status === 'prepared'
      ? t("value_this_preview_is_locked_and_confirmation_will_apply_the_adjustmen", {
          value1: diffSummary.hasChanges
            ? t("diff.summary.counts", {
                adjustments: diffSummary.changedNodes,
                entries: diffSummary.changedEntries,
              })
            : t("diff.summary.none"),
        })
      : operation.status === 'applying'
        ? operation.state?.state === 'mutating'
          ? t("writing_to_sillytavern_keep_tavern_open")
          : operation.state?.state === 'verifying'
            ? t("verifying_sillytavern_write_results")
            : t("rechecking_local_state")
        : null;

  const active = message !== null && dismissedOperation !== operation;

  useEffect(() => {
    if (!active) {
      closeToast(TAVERN_APPLY_TOAST_ID);
      return;
    }
    showToast({
      id: TAVERN_APPLY_TOAST_ID,
      message,
      actions: operation.status === 'failed' && operation.diagnostic
        ? <LocalPreviewCopyFailureButton failure={operation.diagnostic} />
        : undefined,
      tone: failed ? 'warning' : 'info',
      persistent: true,
      onDismiss: () => setDismissedOperation(operation),
    });
  }, [active, message, failed, operation, showToast, closeToast]);

  useEffect(() => () => closeToast(TAVERN_APPLY_TOAST_ID), [closeToast]);

  return null;
}
