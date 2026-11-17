'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';

import { useEffect, useState } from 'react';
import { useToast } from '@daoyuan/ui/toast';
import { CopyDiagnosticsButton } from '@daoyuan/ui/diagnostics';
import {
  formatWorkshopLocalPreviewFailureDetails,
  type WorkshopLocalPreviewFailureDetails,
} from '@daoyuan/previewer/workshop/client/tavern-diagnostics';

import type {
  WorkshopPreviewContextValue,
} from './WorkshopPreviewSession';
import { workshopPreviewUiFailureDetails } from './failure-details';

export type WorkshopPreviewFailureNoticesProps = Pick<
  WorkshopPreviewContextValue,
  'registry' | 'actionError' | 'presentMessage'
>;

const PREVIEW_FAILURE_TOAST_ID = 'workshop-preview-failure';

/** Copies the same reason, subject and evidence the failure was decided on. */
export function LocalPreviewCopyFailureButton({ failure, label, idleIcon }: Readonly<{
  failure: WorkshopLocalPreviewFailureDetails | readonly WorkshopLocalPreviewFailureDetails[];
  /** The idle label, such as the apply toast's "Copy failure details"; "Copy error" when omitted. */
  label?: string;
  idleIcon?: boolean;
}>) {
  const failures = 'length' in failure ? failure : [failure];
  return <CopyDiagnosticsButton idleIcon={idleIcon} label={label} report={formatWorkshopLocalPreviewFailureDetails(failures)} />;
}

export function WorkshopPreviewFailureNotices({
  actionError,
  registry,
  presentMessage,
}: WorkshopPreviewFailureNoticesProps) {
  const t = useTranslations(localPreviewMessages);
  const { locale } = useLocale();
  const { showToast, closeToast } = useToast();
  const registryError = registry.status === 'unavailable'
    ? registry.error
    : null;

  const [dismissed, setDismissed] = useState<readonly [typeof registryError, typeof actionError] | null>(null);
  if (dismissed !== null && (
    (registryError === null && dismissed[0] !== null)
    || (actionError === null && dismissed[1] !== null)
  )) {
    setDismissed([registryError === null ? null : dismissed[0], actionError === null ? null : dismissed[1]]);
  }
  const registryActive = registryError !== null && dismissed?.[0] !== registryError;
  const actionActive = actionError !== null && dismissed?.[1] !== actionError;

  useEffect(() => {
    if (!registryActive && !actionActive) {
      closeToast(PREVIEW_FAILURE_TOAST_ID);
      return;
    }
    const errors = [registryActive ? registryError : null, actionActive ? actionError : null].filter((error) => error !== null);
    showToast({
      id: PREVIEW_FAILURE_TOAST_ID,
      message: registryActive
        ? t("preview_directory_temporarily_unavailable")
        : t("preview_action_incomplete"),
      description: errors
        .map((error) => presentMessage(error.message, locale))
        .join(locale === 'zh' ? '；' : ' '),
      actions: <LocalPreviewCopyFailureButton failure={errors.map((error) => (
        workshopPreviewUiFailureDetails(error)
      ))} />,
      tone: 'warning',
      persistent: true,
      onDismiss: () => setDismissed([registryError, actionError]),
    });
  }, [registryActive, actionActive, registryError, actionError, locale, t, showToast, closeToast, presentMessage]);

  useEffect(() => () => closeToast(PREVIEW_FAILURE_TOAST_ID), [closeToast]);

  return null;
}
