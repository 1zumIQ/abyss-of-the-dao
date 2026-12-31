'use client';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';

import { useEffect, useState } from 'react';
import { useToast } from '@daoyuan/ui/toast';
import { CopyDiagnosticsButton } from '@daoyuan/ui/diagnostics';
import {
  FailureUploadSwitch,
  type DiagnosticsUpload,
  type DiagnosticsUploadOutcome,
} from '@daoyuan/ui/diagnostics-upload';
import { useDiagnosticsUploadAvailable } from '@daoyuan/ui/diagnostics-upload-availability';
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
  /** Override the shared diagnostics label when needed. */
  label?: string;
  idleIcon?: boolean;
}>) {
  const failures = 'length' in failure ? failure : [failure];
  return <CopyDiagnosticsButton idleIcon={idleIcon} label={label} report={formatWorkshopLocalPreviewFailureDetails(failures)} />;
}

/** The weakest delivery of several failures sent together decides what the notice reports. */
const UPLOAD_OUTCOME_ORDER: readonly DiagnosticsUploadOutcome[] = ['failed', 'unavailable', 'unconfirmed', 'recorded', 'sent'];

/** One send for every reported failure a notice shows; null when none can be sent. */
function combinedUpload(uploads: readonly DiagnosticsUpload[]): DiagnosticsUpload | null {
  if (uploads.length <= 1) return uploads[0] ?? null;
  return () => runPromise(Effect.map(
    portStep(() => Promise.all(uploads.map((upload) => upload()))),
    (outcomes) => UPLOAD_OUTCOME_ORDER.find((outcome) => outcomes.includes(outcome)) ?? 'sent',
  ));
}

function sameUploads(left: readonly DiagnosticsUpload[], right: readonly DiagnosticsUpload[]): boolean {
  return left.length === right.length && left.every((upload, index) => upload === right[index]);
}

/**
 * The combined send, kept while the notice shows the same failures: the switch
 * sends again whenever its upload changes, so a re-render must not replace it.
 */
function useCombinedUpload(failures: readonly WorkshopLocalPreviewFailureDetails[]): DiagnosticsUpload | null {
  const uploads = failures.flatMap((failure) => failure.upload ? [failure.upload] : []);
  const [combined, setCombined] = useState(() => ({ uploads, upload: combinedUpload(uploads) }));
  if (sameUploads(combined.uploads, uploads)) return combined.upload;
  const next = { uploads, upload: combinedUpload(uploads) };
  setCombined(next);
  return next.upload;
}

/**
 * The per-failure send of a Local Preview notice. Toasts render in a host
 * outside the app's tree, so the caller reads the deployment's availability.
 * In a toast it belongs in the actions: an urgent toast's description is also
 * mounted in a hidden announcement, which would send the failure again.
 */
export function LocalPreviewFailureUploadSwitch({ failure, available }: Readonly<{
  failure: WorkshopLocalPreviewFailureDetails | readonly WorkshopLocalPreviewFailureDetails[];
  available: boolean;
}>) {
  const upload = useCombinedUpload('length' in failure ? failure : [failure]);
  return <FailureUploadSwitch available={available} upload={upload} />;
}

export function WorkshopPreviewFailureNotices({
  actionError,
  registry,
  presentMessage,
}: WorkshopPreviewFailureNoticesProps) {
  const t = useTranslations(localPreviewMessages);
  const { locale } = useLocale();
  const { showToast, closeToast } = useToast();
  const uploadAvailable = useDiagnosticsUploadAvailable();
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
    const failures = errors.map((error) => workshopPreviewUiFailureDetails(error));
    showToast({
      id: PREVIEW_FAILURE_TOAST_ID,
      message: registryActive
        ? t("preview_directory_temporarily_unavailable")
        : t("preview_action_incomplete"),
      description: errors
        .map((error) => presentMessage(error.message, locale))
        .join(locale === 'zh' ? '；' : ' '),
      // Actions, unlike the description, stay out of the warning's screen-reader announcement.
      actions: <>
        <LocalPreviewFailureUploadSwitch available={uploadAvailable} failure={failures} />
        <LocalPreviewCopyFailureButton failure={failures} />
      </>,
      tone: 'warning',
      persistent: true,
      onDismiss: () => setDismissed([registryError, actionError]),
    });
  }, [registryActive, actionActive, registryError, actionError, locale, t, showToast, closeToast, presentMessage, uploadAvailable]);

  useEffect(() => () => closeToast(PREVIEW_FAILURE_TOAST_ID), [closeToast]);

  return null;
}
