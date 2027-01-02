'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { presentWorkshopTavernActionError } from '@daoyuan/previewer/workshop/client/tavern-action-error';
import { Button } from '@daoyuan/ui/button';
import { Notice } from '@daoyuan/ui/notice';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

import type { WorkshopLocalPreviewFailureDetails } from '@daoyuan/previewer/workshop/client/tavern-diagnostics';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { useToast } from '@daoyuan/ui/toast';
import { useDiagnosticsUploadAvailable } from '@daoyuan/ui/diagnostics-upload-availability';
import {
  LocalPreviewCopyFailureButton,
  LocalPreviewFailureUploadSwitch,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewFailureNotices';

import { usePlannedInjection } from './session-findings';
import { tavernSnapshotMessages } from './tavern-snapshot-messages';

const TAVERN_APPLY_TOAST_ID = 'workshop-tavern-apply';
const TAVERN_CONNECTION_TOAST_ID = 'workshop-tavern-connection';

/** A failed read or save: what happened, what the user can do about it, and its report. */
export type TavernFailure = Readonly<{
  message: string;
  actions: ReactNode;
  diagnostic: WorkshopLocalPreviewFailureDetails | undefined;
  dismiss(): void;
}>;

/** The operation's failure until the user dismisses it, for its toast and for the phone layers that cover the toast. */
export function useTavernFailure(
  { presentMessage, state: { readOnly }, tavern: { bridge, operation, snapshotAvailable } }: WorkshopPreviewContextValue,
  onReadAgain: () => void,
): TavernFailure | null {
  const t = useTranslations(tavernSnapshotMessages);
  const { locale } = useLocale();
  const [dismissed, setDismissed] = useState<typeof operation | null>(null);
  // While the baseline stands the failed step can be repeated; without it, only another read leads on.
  const canReadAgain = bridge.status === 'ready' && !snapshotAvailable && !readOnly;
  return useMemo(() => {
    if (operation.status !== 'failed' || operation === dismissed) return null;
    const { action, diagnostic } = operation;
    return {
      message: 'error' in operation
        ? presentWorkshopTavernActionError(action, operation.error, locale, diagnostic ? 'notice' : 'full')
        : presentMessage(operation.message, locale),
      actions: (
        <>
          {canReadAgain ? <Button onClick={onReadAgain} size="sm" type="button" variant="outline">{t('read_again')}</Button> : null}
          {diagnostic ? <LocalPreviewCopyFailureButton failure={diagnostic} idleIcon={false} label={t('copy_failure_details')} /> : null}
        </>
      ),
      diagnostic,
      dismiss: () => setDismissed(operation),
    };
  }, [canReadAgain, dismissed, locale, onReadAgain, operation, presentMessage, t]);
}

/**
 * The failure inside a phone sheet or the search results, which cover its toast. The toast still announces it and
 * sends its report.
 */
export function TavernFailureNotice({ failure: { message, actions, dismiss } }: Readonly<{ failure: TavernFailure }>) {
  return <Notice action={actions} onDismiss={dismiss} tone="warning">{message}</Notice>;
}

/** The Tavern operation's notification, and the failed connection's, outside both the page flow and the dock's clipping. */
export function TavernApplyFeedback({ preview, failure, onReview }: Readonly<{
  preview: WorkshopPreviewContextValue;
  failure: TavernFailure | null;
  /** Shows what the prepared save changes, where this page has a place for it. */
  onReview?: (() => void) | undefined;
}>) {
  const t = useTranslations(tavernSnapshotMessages);
  const planned = usePlannedInjection(preview.state);
  const { showToast, closeToast } = useToast();
  const uploadAvailable = useDiagnosticsUploadAvailable();
  const { bridge, operation } = preview.tavern;
  const connectionFailure = 'failure' in bridge ? bridge.failure : null;
  const pending = operation.status === 'prepared' || operation.status === 'applying' ? operation : null;
  const progress = pending && `${pending.status}:${pending.preview.previewId}`;
  const [dismissedProgress, setDismissedProgress] = useState<string | null>(null);
  const { summary } = preview.state.projection.diff;
  const plannedText = planned.join('\n');
  const message = failure?.message ?? (
    pending === null ? null
      : pending.status === 'prepared' ? t('prepared.summary', {
        changes: summary.hasChanges
          ? t('diff.summary.counts', { adjustments: summary.changedNodes, entries: summary.changedEntries })
          : t('diff.summary.none'),
      })
        : pending.state?.state === 'mutating' ? t('writing_to_sillytavern_keep_tavern_open')
          : pending.state?.state === 'verifying' ? t('verifying_sillytavern_write_results')
            : t('rechecking_local_state')
  );
  const active = message !== null && (failure !== null || dismissedProgress !== progress);
  const prepared = failure === null && pending?.status === 'prepared';

  useEffect(() => {
    if (!active) {
      closeToast(TAVERN_APPLY_TOAST_ID);
      return;
    }
    showToast({
      id: TAVERN_APPLY_TOAST_ID,
      // Marked so the phone page can keep it out of the way while a sheet or the ⋯ menu is open.
      message: <span data-tavern-apply-toast="">{message}</span>,
      description: prepared && plannedText
        ? plannedText.split('\n').map(text => <p key={text}>{text}</p>)
        : undefined,
      actions: failure ? (
        <>
          {failure.diagnostic ? <LocalPreviewFailureUploadSwitch available={uploadAvailable} failure={failure.diagnostic} /> : null}
          {failure.actions}
        </>
      ) : prepared && onReview ? (
        <Button onClick={onReview} size="sm" type="button" variant="outline">{t('review_changes')}</Button>
      ) : undefined,
      tone: failure ? 'warning' : 'info',
      persistent: true,
      onDismiss: failure?.dismiss ?? (() => setDismissedProgress(progress)),
    });
  }, [active, closeToast, failure, message, onReview, plannedText, prepared, progress, showToast, t, uploadAvailable]);

  useEffect(() => () => closeToast(TAVERN_APPLY_TOAST_ID), [closeToast]);

  useEffect(() => {
    if (connectionFailure === null) return;
    showToast({
      id: TAVERN_CONNECTION_TOAST_ID,
      message: t('connection_failed_reopen'),
      actions: (
        <>
          <LocalPreviewFailureUploadSwitch available={uploadAvailable} failure={connectionFailure} />
          <LocalPreviewCopyFailureButton failure={connectionFailure} idleIcon={false} label={t('copy_failure_details')} />
        </>
      ),
      tone: 'warning',
      persistent: true,
    });
    return () => closeToast(TAVERN_CONNECTION_TOAST_ID);
  }, [closeToast, connectionFailure, showToast, t, uploadAvailable]);

  return null;
}
