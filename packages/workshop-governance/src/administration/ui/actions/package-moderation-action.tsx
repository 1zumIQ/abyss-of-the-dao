'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { selectMessage } from '@daoyuan/i18n/core';
import { messages } from '../messages';


import { Button } from '@daoyuan/ui/button';
import type { ReactNode } from 'react';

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

/** What a trigger needs to offer the action: unlisting an available work or restoring an unlisted one. */
type PackageModerationTrigger = Readonly<{
  action: 'soft-delete' | 'restore';
  disabled: boolean;
  label: string;
  open: () => void;
}>;

function PackageModerationButton({
  action,
  disabled,
  label,
  open,
  targetLabel,
}: PackageModerationTrigger & Readonly<{ targetLabel: string }>) {
  return (
    <Button
      aria-label={`${label} ${targetLabel}`}
      disabled={disabled}
      onClick={open}
      type="button"
      variant={action === 'soft-delete' ? 'destructive' : 'outline'}
    >
      {label}
    </Button>
  );
}

/**
 * Unlists or restores a work after a confirmed reason. The trigger defaults to a button; a row
 * menu passes its own item through `children`, and the dialog and outcome notice stay mounted
 * beside it.
 */
export function PackageModerationAction({
  availability,
  availabilityRevision,
  availabilityUpdatedAt,
  children,
  disabled = false,
  onReadModelChanged,
  packageId,
  packageRecordId,
  targetLabel = packageId,
}: Readonly<{
  availability: 'available' | 'withdrawn';
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  children?: (trigger: PackageModerationTrigger) => ReactNode;
  disabled?: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  packageId: string;
  packageRecordId: string;
  /** Names the work in the dialog; the package ID when no title is at hand. */
  targetLabel?: string;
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

  const trigger: PackageModerationTrigger = {
    action,
    disabled,
    label: action === 'soft-delete' ? translateCopy("packagemoderationaction.unlist") : translateCopy("packagemoderationaction.restore"),
    open: () => changeOpen(true),
  };

  return (
    <>
      {children ? children(trigger) : <PackageModerationButton {...trigger} targetLabel={targetLabel} />}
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
        targetLabel={targetLabel}
        title={action === 'soft-delete'
          ? translateCopy("packagemoderationaction.unlistPackage", { value1: targetLabel })
          : translateCopy("packagemoderationaction.restorePackage", { value1: targetLabel })}
      />
      <AdministrationNotice notice={notice} />
    </>
  );
}
