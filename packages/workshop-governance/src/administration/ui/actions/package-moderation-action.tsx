'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { selectMessage } from '@daoyuan/i18n/core';
import { messages } from '../messages';


import { Button } from '@daoyuan/ui/button';

import {
  workshopPackageModerationHttpResponseCodec,
} from '@daoyuan/workshop-governance/moderation/domain';
import { sendWorkshopMutation } from '@daoyuan/workshop-client/shell/client-http';

import {
  buildPackageModerationMutation,
  packageModerationTransition,
} from './commands';
import { AdministrationNotice } from './administration-notice';
import { assertModerationMutationOutcome } from './moderation-mutation-outcome';
import { useModerationReasonAction } from './moderation-reason-action';
import { ModerationReasonDialog } from './moderation-reason-dialog';

export function PackageModerationAction({
  availability,
  availabilityRevision,
  availabilityUpdatedAt,
  disabled = false,
  onReadModelChanged,
  packageId,
  packageRecordId,
}: Readonly<{
  availability: 'available' | 'withdrawn';
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  disabled?: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  packageId: string;
  packageRecordId: string;
}>) {
  const translateCopy = useTranslations(messages);
  const { action, nextAvailability } = packageModerationTransition(availability);
  const reasonId = `package-reason-${packageRecordId}`;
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
      committed: selectMessage(messages, "packagemoderationaction.statusRegisteredPublicDirectorySyncPending"),
      failed: selectMessage(messages, "packagemoderationaction.contentStatusCouldNotBeChangedCheckTheReason"),
      reloadFailed: selectMessage(messages, "packagemoderationaction.statusRegisteredButTheLatestAdministrationDataCouldNot"),
    },
    disabled,
    onReadModelChanged,
    request: (reason) => ({
      intent: {
        action,
        availabilityRevision,
        availabilityUpdatedAt,
        packageId,
        reason,
      },
      send: async (mutationId) => {
        const response = await sendWorkshopMutation({
          ...buildPackageModerationMutation({
            availability,
            availabilityRevision,
            availabilityUpdatedAt,
            mutationId,
            packageRecordId,
            reason,
          }),
          operationLabel: action === 'soft-delete' ? translateCopy("packagemoderationaction.contentRemoval") : translateCopy("packagemoderationaction.contentRestoration"),
          responseSchema: workshopPackageModerationHttpResponseCodec.decodedSchema,
        });
        assertModerationMutationOutcome({
          availability: nextAvailability,
          availabilityRevision,
          availabilityUpdatedAt,
          mutationId,
          packageId,
          packageRecordId,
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
        aria-label={`${action === 'soft-delete' ? translateCopy("packagemoderationaction.unlist") : translateCopy("packagemoderationaction.restore")} ${packageId}`}
        disabled={disabled}
        onClick={() => changeOpen(true)}
        type="button"
        variant={action === 'soft-delete' ? 'destructive' : 'outline'}
      >
        {action === 'soft-delete' ? translateCopy("packagemoderationaction.unlist") : translateCopy("packagemoderationaction.restore")}
      </Button>
      <ModerationReasonDialog
        confirmLabel={action === 'soft-delete' ? translateCopy("packagemoderationaction.confirmUnlisting") : translateCopy("packagemoderationaction.confirmRestoration")}
        confirmVariant={action === 'soft-delete' ? 'destructive' : 'default'}
        description={translateCopy("packagemoderationaction.thisActionChangesOnlyWhetherThePackageIsPublic")}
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
        reasonLabel={action === 'soft-delete' ? translateCopy("packagemoderationaction.unlistingReason") : translateCopy("packagemoderationaction.restorationReason")}
        targetLabel={packageId}
        title={action === 'soft-delete'
          ? translateCopy("packagemoderationaction.unlistPackage", { value1: packageId })
          : translateCopy("packagemoderationaction.restorePackage", { value1: packageId })}
      />
      <AdministrationNotice notice={notice} />
    </>
  );
}
