'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { selectMessage } from '@daoyuan/i18n/core';
import { messages } from '../messages';


import { Button } from '@daoyuan/ui/button';

import {
  workshopPackageReleaseModerationHttpResponseCodec,
} from '@daoyuan/workshop-governance/moderation/domain';
import { sendWorkshopMutation } from '@daoyuan/workshop-client/shell/client-http';

import {
  buildPackageReleaseModerationMutation,
  releaseModerationTransition,
} from './commands';
import { AdministrationNotice } from './administration-notice';
import { assertModerationMutationOutcome } from './moderation-mutation-outcome';
import { useModerationReasonAction } from './moderation-reason-action';
import { ModerationReasonDialog } from './moderation-reason-dialog';

export function ReleaseModerationAction({
  availability,
  availabilityRevision,
  availabilityUpdatedAt,
  disabled = false,
  onReadModelChanged,
  packageId,
  packageRecordId,
  releaseId,
  version,
}: Readonly<{
  availability: 'available' | 'yanked';
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  disabled?: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  packageId: string;
  packageRecordId: string;
  releaseId: string;
  version: string;
}>) {
  const translateCopy = useTranslations(messages);
  const { action, nextAvailability } = releaseModerationTransition(availability);
  const reasonId = `release-reason-${releaseId}`;
  const targetLabel = `${packageId} v${version}`;
  const actionTitle = action === 'yank'
    ? translateCopy("releasemoderationaction.withdrawVersion", { value1: targetLabel })
    : translateCopy("releasemoderationaction.restoreVersion", { value1: targetLabel });
  const {
    changeOpen,
    error,
    errorDetails,
    reasonInvalid,
    notice,
    open,
    pending,
    submit,
  } = useModerationReasonAction({
    copy: {
      committed: selectMessage(messages, "releasemoderationaction.versionStatusSavedPublicDirectorySyncPending"),
      failed: selectMessage(messages, "releasemoderationaction.versionStatusCouldNotBeChangedCheckTheReason"),
      reloadFailed: selectMessage(messages, "releasemoderationaction.versionStatusSavedButTheLatestAdministrationDataCould"),
    },
    disabled,
    onReadModelChanged,
    request: (reason) => ({
      intent: {
        action,
        availabilityRevision,
        availabilityUpdatedAt,
        packageRecordId,
        releaseId,
        reason,
      },
      send: async (mutationId) => {
        const response = await sendWorkshopMutation({
          ...buildPackageReleaseModerationMutation({
            availability,
            availabilityRevision,
            availabilityUpdatedAt,
            mutationId,
            packageRecordId,
            releaseId,
            reason,
          }),
          operationLabel: actionTitle,
          responseSchema:
            workshopPackageReleaseModerationHttpResponseCodec.decodedSchema,
        });
        assertModerationMutationOutcome({
          availability: nextAvailability,
          availabilityRevision,
          availabilityUpdatedAt,
          mutationId,
          packageId,
          packageRecordId,
          releaseId,
        }, {
          ...response.data.state,
          changed: response.data.changed,
          mutationId: response.data.mutationId,
        });
      },
    }),
  });

  return (
    <>
      <Button
        aria-label={`${action === 'yank' ? translateCopy("releasemoderationaction.withdraw") : translateCopy("packagemoderationaction.restore")} ${targetLabel}`}
        disabled={disabled}
        onClick={() => changeOpen(true)}
        type="button"
        variant={action === 'yank' ? 'destructive' : 'outline'}
      >
        {action === 'yank' ? translateCopy("releasemoderationaction.withdraw") : translateCopy("packagemoderationaction.restore")}
      </Button>
      <ModerationReasonDialog
        confirmLabel={action === 'yank' ? translateCopy("releasemoderationaction.confirmWithdrawal") : translateCopy("packagemoderationaction.confirmRestoration")}
        confirmVariant={action === 'yank' ? 'destructive' : 'default'}
        description={translateCopy("releasemoderationaction.thisActionChangesOnlyWhetherThisVersionIsPublic")}
        error={error}
        errorDetails={errorDetails}
        reasonInvalid={reasonInvalid}
        onOpenChange={changeOpen}
        onSubmit={(event) => { void submit(event); }}
        open={open}
        pending={pending}
        pendingLabel={translateCopy("packagemoderationaction.submitting")}
        reasonDescription={translateCopy("packagemoderationaction.submissionChecksTheContentStateShownOnThisPage")}
        reasonId={reasonId}
        reasonLabel={action === 'yank' ? translateCopy("releasemoderationaction.withdrawalReason") : translateCopy("packagemoderationaction.restorationReason")}
        targetLabel={targetLabel}
        title={actionTitle}
      />
      <AdministrationNotice notice={notice} />
    </>
  );
}
