'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { selectMessage } from '@daoyuan/i18n/core';
import { messages } from '../messages';


import { Button } from '@daoyuan/ui/button';
import type { ReactNode } from 'react';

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

/** What a trigger needs to offer the action: withdrawing an available version or restoring a withdrawn one. */
type ReleaseModerationTrigger = Readonly<{
  action: 'yank' | 'restore';
  /** Names the action and its version, e.g. "Withdraw 青云宗扩展 v0.9.4". */
  accessibleLabel: string;
  disabled: boolean;
  label: string;
  open: () => void;
}>;

/**
 * Withdraws or restores one version after a confirmed reason. The trigger defaults to a button; a
 * row passes its own through `children`, and the dialog and outcome notice stay mounted beside it.
 */
export function ReleaseModerationAction({
  availability,
  availabilityRevision,
  availabilityUpdatedAt,
  children,
  disabled = false,
  onReadModelChanged,
  packageId,
  packageRecordId,
  releaseId,
  title,
  version,
}: Readonly<{
  availability: 'available' | 'yanked';
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  children?: (trigger: ReleaseModerationTrigger) => ReactNode;
  disabled?: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  packageId: string;
  packageRecordId: string;
  releaseId: string;
  /** Names the work in the dialog; the package ID when no title is at hand. */
  title?: string;
  version: string;
}>) {
  const translateCopy = useTranslations(messages);
  const { action, nextAvailability } = releaseModerationTransition(availability);
  const reasonId = `release-reason-${releaseId}`;
  const targetLabel = `${title ?? packageId} v${version}`;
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

  const label = action === 'yank'
    ? translateCopy("releasemoderationaction.withdraw")
    : translateCopy("packagemoderationaction.restore");
  const trigger: ReleaseModerationTrigger = {
    action,
    accessibleLabel: `${label} ${targetLabel}`,
    disabled,
    label,
    open: () => changeOpen(true),
  };

  return (
    <>
      {children ? children(trigger) : (
        <Button
          aria-label={trigger.accessibleLabel}
          disabled={disabled}
          onClick={trigger.open}
          type="button"
          variant={action === 'yank' ? 'destructive' : 'outline'}
        >
          {label}
        </Button>
      )}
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
