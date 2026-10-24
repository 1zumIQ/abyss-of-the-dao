'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@/modules/local-preview/ui/messages';

import { useEffect, useState } from 'react';
import { useToast } from '@daoyuan/ui/toast';
import { CopyDiagnosticsButton } from '@daoyuan/ui/diagnostics';
import {
  formatWorkshopLocalPreviewFailureDetails,
  type WorkshopLocalPreviewFailureDetails,
} from '@/modules/local-preview/client/tavern-diagnostics';

import type {
  WorkshopPreviewContextValue,
} from './WorkshopPreviewProvider';
import { workshopPreviewUiFailureDetails } from './failure-details';
import { presentWorkshopPreviewUiMessage } from './failure-messages';

export type WorkshopPreviewFailureNoticesProps = Pick<
  WorkshopPreviewContextValue,
  'registry' | 'actionError'
>;

const PREVIEW_FAILURE_TOAST_ID = 'workshop-preview-failure';

/** Copies the same reason, subject and evidence the failure was decided on. */
export function LocalPreviewCopyFailureButton({ failure }: Readonly<{
  failure: WorkshopLocalPreviewFailureDetails | readonly WorkshopLocalPreviewFailureDetails[];
}>) {
  const failures = 'length' in failure ? failure : [failure];
  return <CopyDiagnosticsButton report={formatWorkshopLocalPreviewFailureDetails(failures)} />;
}

export function WorkshopPreviewFailureNotices({
  actionError,
  registry,
}: WorkshopPreviewFailureNoticesProps) {
  const t = useTranslations(localPreviewMessages);
  const { locale } = useLocale();
  const { showToast, closeToast } = useToast();
  const registryError = registry.status === 'unavailable'
    ? registry.error
    : null;

  const [dismissed, setDismissed] = useState<readonly [typeof registryError, typeof actionError] | null>(null);
  const hasErrors = registryError !== null || actionError !== null;
  if (!hasErrors && dismissed !== null) setDismissed(null);
  const active = hasErrors
    && !(dismissed?.[0] === registryError && dismissed?.[1] === actionError);

  useEffect(() => {
    if (!active) {
      closeToast(PREVIEW_FAILURE_TOAST_ID);
      return;
    }
    const errors = [registryError, actionError].filter((error) => error !== null);
    showToast({
      id: PREVIEW_FAILURE_TOAST_ID,
      message: registryError
        ? t("preview_directory_temporarily_unavailable")
        : t("preview_action_incomplete"),
      description: errors
        .map((error) => presentWorkshopPreviewUiMessage(error.message, locale))
        .join(locale === 'zh' ? '；' : ' '),
      actions: <LocalPreviewCopyFailureButton failure={errors.map((error) => (
        workshopPreviewUiFailureDetails(error)
      ))} />,
      tone: 'warning',
      persistent: true,
      onDismiss: () => setDismissed([registryError, actionError]),
    });
  }, [active, registryError, actionError, locale, t, showToast, closeToast]);

  useEffect(() => () => closeToast(PREVIEW_FAILURE_TOAST_ID), [closeToast]);

  return null;
}
