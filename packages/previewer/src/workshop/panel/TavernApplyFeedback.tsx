'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { presentWorkshopTavernActionError } from '@daoyuan/previewer/workshop/client/tavern-action-error';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { injectionNotice } from './configuration-session';
import { tavernSnapshotMessages } from './tavern-snapshot-messages';

import { useEffect, useState } from 'react';

import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { useToast } from '@daoyuan/ui/toast';
import { useDiagnosticsUploadAvailable } from '@daoyuan/ui/diagnostics-upload';
import {
  LocalPreviewCopyFailureButton,
  LocalPreviewFailureUploadSwitch,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewFailureNotices';

const TAVERN_APPLY_TOAST_ID = 'workshop-tavern-apply';

/** One operation-owned notification outside both the page flow and the dock's clipping. */
export function TavernApplyFeedback({ preview }: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const t = useTranslations(tavernSnapshotMessages);
  const workbench = useTranslations(configurationWorkbenchMessages);
  const notice = injectionNotice(preview.state);
  const pool = [
    notice && workbench(notice),
    preview.state.card?.bundleControls?.directDirectory && workbench('bundle.direct'),
  ].filter(Boolean).join(' ');
  const { locale } = useLocale();
  const { showToast, closeToast } = useToast();
  const uploadAvailable = useDiagnosticsUploadAvailable();
  const { operation } = preview.tavern;
  const feedbackOperation = operation.status === 'prepared' || operation.status === 'applying'
    ? `${operation.status}:${operation.preview.previewId}`
    : operation;
  const [dismissedOperation, setDismissedOperation] = useState<typeof feedbackOperation | null>(null);
  const failed = operation.status === 'failed';
  const diffSummary = preview.state.projection.diff.summary;
  const message = failed
    ? 'error' in operation ? presentWorkshopTavernActionError(operation.action, operation.error, locale) : preview.presentMessage(operation.message, locale)
    : operation.status === 'prepared' && operation.retirement
      ? t('retire_confirmation', {
          name: operation.retirement.worldbookName,
          replacements: operation.retirement.replacementRestores,
          extensions: operation.retirement.extensionRemovals,
        })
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

  const active = message !== null && dismissedOperation !== feedbackOperation;

  useEffect(() => {
    if (!active) {
      closeToast(TAVERN_APPLY_TOAST_ID);
      return;
    }
    showToast({
      id: TAVERN_APPLY_TOAST_ID,
      // Marked so the phone page can keep it out of the way while a sheet or the ⋯ menu is open.
      message: <span data-tavern-apply-toast="">{message}{operation.status === 'prepared' && pool && <> {pool}</>}</span>,
      actions: operation.status === 'failed' && operation.diagnostic
        ? <>
          <LocalPreviewFailureUploadSwitch available={uploadAvailable} failure={operation.diagnostic} />
          {/* The boards word it "Copy failure details", a plain outline button. */}
          <LocalPreviewCopyFailureButton failure={operation.diagnostic} idleIcon={false} label={t('copy_failure_details')} />
        </>
        : undefined,
      tone: failed ? 'warning' : 'info',
      persistent: true,
      onDismiss: () => setDismissedOperation(feedbackOperation),
    });
  }, [active, message, pool, failed, operation, feedbackOperation, showToast, closeToast, uploadAvailable]);

  useEffect(() => () => closeToast(TAVERN_APPLY_TOAST_ID), [closeToast]);

  return null;
}
