'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';

import { useEffect, useState } from 'react';
import { useToast } from '@daoyuan/ui/toast';
import { CopyDiagnosticsButton } from '@daoyuan/ui/diagnostics';
import { FailureUploadSwitch } from '@daoyuan/ui/diagnostics-upload';
import { useDiagnosticsUploadAvailable } from '@daoyuan/ui/diagnostics-upload-availability';
import {
  formatWorkshopLocalPreviewFailureDetails,
  type WorkshopLocalPreviewFailureDetails,
} from '@daoyuan/previewer/workshop/client/tavern-diagnostics';

import type {
  WorkshopPreviewContextValue,
} from './WorkshopPreviewSession';
import { workshopPreviewUiFailureDetails } from './failure-details';
import type { WorkshopPreviewUiError } from './failure-policy';

export type WorkshopPreviewFailureNoticesProps = Pick<
  WorkshopPreviewContextValue,
  'registry' | 'actionError' | 'presentMessage'
>;

const REGISTRY_FAILURE_TOAST_ID = 'workshop-preview-registry-failure';
const ACTION_FAILURE_TOAST_ID = 'workshop-preview-action-failure';

/** Copies the same reason, subject and evidence the failure was decided on. */
export function LocalPreviewCopyFailureButton({ failure, label, idleIcon }: Readonly<{
  failure: WorkshopLocalPreviewFailureDetails | readonly WorkshopLocalPreviewFailureDetails[];
  /** Override the shared diagnostics label when needed. */
  label?: string;
  idleIcon?: boolean;
}>) {
  const failures = 'length' in failure ? failure : [failure];
  return <CopyDiagnosticsButton idleIcon={idleIcon} label={label} report={formatWorkshopLocalPreviewFailureDetails(failures)} />;
}

/**
 * The per-failure send of a Local Preview notice. Toasts render in a host
 * outside the app's tree, so the caller reads the deployment's availability.
 * In a toast it belongs in the actions: an urgent toast's description is also
 * mounted in a hidden announcement, which would send the failure again.
 */
export function LocalPreviewFailureUploadSwitch({ failure, available }: Readonly<{
  failure: WorkshopLocalPreviewFailureDetails;
  available: boolean;
}>) {
  return <FailureUploadSwitch available={available} upload={failure.upload} />;
}

/** One failure's notification: its own title, report and dismissal, gone once the session recovers from it. */
function useFailureToast(id: string, title: string, error: WorkshopPreviewUiError | null, message: string | null) {
  const { showToast, closeToast } = useToast();
  const uploadAvailable = useDiagnosticsUploadAvailable();
  const [dismissed, setDismissed] = useState<WorkshopPreviewUiError | null>(null);
  if (error === null && dismissed !== null) setDismissed(null);
  const active = error !== null && error !== dismissed;

  useEffect(() => {
    if (!active) {
      closeToast(id);
      return;
    }
    const failure = workshopPreviewUiFailureDetails(error);
    showToast({
      id,
      message: title,
      description: message,
      // Actions, unlike the description, stay out of the warning's screen-reader announcement.
      actions: <>
        <LocalPreviewFailureUploadSwitch available={uploadAvailable} failure={failure} />
        <LocalPreviewCopyFailureButton failure={failure} />
      </>,
      tone: 'warning',
      persistent: true,
      onDismiss: () => setDismissed(error),
    });
  }, [active, closeToast, error, id, message, showToast, title, uploadAvailable]);

  useEffect(() => () => closeToast(id), [closeToast, id]);
}

/** The directory's failure and the last action's: each keeps its own notification, because each recovers alone. */
export function WorkshopPreviewFailureNotices({
  actionError,
  registry,
  presentMessage,
}: WorkshopPreviewFailureNoticesProps) {
  const t = useTranslations(localPreviewMessages);
  const { locale } = useLocale();
  const registryError = registry.status === 'unavailable' ? registry.error : null;
  const describe = (error: WorkshopPreviewUiError | null) => error && presentMessage(error.message, locale);
  useFailureToast(REGISTRY_FAILURE_TOAST_ID, t('preview_directory_temporarily_unavailable'), registryError, describe(registryError));
  useFailureToast(ACTION_FAILURE_TOAST_ID, t('preview_action_incomplete'), actionError, describe(actionError));
  return null;
}
