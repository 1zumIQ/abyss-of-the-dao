'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/messages';


import { Button } from '@daoyuan/ui/button';
import { useState } from 'react';

import {
  workshopPackageReleaseModerationHttpResponseCodec,
} from '@/modules/moderation/domain';
import {
  presentWorkshopMutationFailure,
  sendWorkshopMutation,
} from '@/modules/shell/ui';

import {
  buildPackageReleaseModerationMutation,
  canonicalizeAdministrationReason,
  releaseModerationTransition,
} from './commands';
import { useAdministrationMutation } from './administration-mutation';
import {
  ModerationActionNotice,
  type ModerationActionNoticeState,
} from './moderation-action-notice';
import { assertModerationMutationOutcome } from './moderation-mutation-outcome';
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
  const mutation = useAdministrationMutation(onReadModelChanged);
  const { pending } = mutation;
  const [open, setOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && open) setOpen(false);
  }
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<ModerationActionNoticeState | null>(null);
  const { action, nextAvailability } = releaseModerationTransition(availability);
  const reasonId = `release-reason-${releaseId}`;
  const targetLabel = `${packageId} v${version}`;
  const actionTitle = action === 'yank'
    ? translateCopy("releasemoderationaction.withdrawVersion", { value1: targetLabel })
    : translateCopy("releasemoderationaction.restoreVersion", { value1: targetLabel });

  function changeOpen(next: boolean) {
    if (disabled || pending) return;
    setOpen(next);
    setError(null);
    if (next) setNotice(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    const rawReason = new FormData(event.currentTarget).get('reason');
    if (typeof rawReason !== 'string') {
      setError(translateCopy("packagemoderationaction.enterAReasonForThisAction"));
      return;
    }

    let reason: string;
    try {
      reason = canonicalizeAdministrationReason(rawReason);
    } catch {
      setError(translateCopy("releasemoderationaction.versionStatusCouldNotBeChangedCheckTheReason"));
      return;
    }

    setError(null);
    setNotice(null);
    const outcome = await mutation.run({
      action,
      availabilityRevision,
      availabilityUpdatedAt,
      packageRecordId,
      releaseId,
      reason,
    }, async (mutationId) => {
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
    });
    switch (outcome.status) {
      case 'committed':
        setOpen(false);
        setNotice(await outcome.reloaded
          ? {
              message: translateCopy("releasemoderationaction.versionStatusSavedPublicDirectorySyncPending"),
              tone: 'success',
            }
          : {
              message: translateCopy("releasemoderationaction.versionStatusSavedButTheLatestAdministrationDataCould"),
              tone: 'error',
            });
        return;
      case 'reconciling':
        setOpen(false);
        setError(null);
        setNotice({ message: outcome.message, tone: 'error' });
        return;
      case 'failed':
        setError(presentWorkshopMutationFailure(
          outcome.error,
          translateCopy("releasemoderationaction.versionStatusCouldNotBeChangedCheckTheReason"),
        ));
        return;
    }
  }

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
        onOpenChange={changeOpen}
        onSubmit={(event) => { void submit(event); }}
        open={!disabled && open}
        pending={pending}
        pendingLabel={translateCopy("packagemoderationaction.submitting")}
        reasonDescription={translateCopy("packagemoderationaction.submissionChecksTheContentStateShownOnThisPage")}
        reasonId={reasonId}
        reasonLabel={action === 'yank' ? translateCopy("releasemoderationaction.withdrawalReason") : translateCopy("packagemoderationaction.restorationReason")}
        targetLabel={targetLabel}
        title={actionTitle}
      />
      <ModerationActionNotice notice={notice} />
    </>
  );
}
