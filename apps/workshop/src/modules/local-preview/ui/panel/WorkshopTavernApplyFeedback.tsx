'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { presentWorkshopTavernActionError } from '@/modules/local-preview/client/tavern-action-error';
import { presentWorkshopPreviewUiMessage } from '@/modules/local-preview/ui/session/workshop-preview-failure-messages';
import { tavernSnapshotMessages } from '@/modules/local-preview/ui/panel/tavern-snapshot-messages';

import { useState } from 'react';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';
import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';


/** One operation-owned notice outside both the page flow and the dock's clipping. */
export function WorkshopTavernApplyFeedback({ preview }: Readonly<{
  preview: WorkshopPreviewContextValue;
}>) {
  const t = useTranslations(tavernSnapshotMessages);
  const { locale } = useLocale();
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

  if (!message || dismissedOperation === operation) {
    return null;
  }

  return (
    <WorkshopNotice
      floating
      label={t("sillytavern_apply_status")}
      role={failed ? 'alert' : 'status'}
      tone={failed ? 'warning' : 'info'}
      onDismiss={() => setDismissedOperation(operation)}
      dismissLabel={t("dismiss_apply_notice")}
    >
      {message}
      {operation.status === 'failed' && operation.diagnostic ? <WorkshopFailureDetails {...operation.diagnostic} /> : null}
    </WorkshopNotice>
  );
}
