'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/messages';


import { Button } from '@daoyuan/ui/button';
import { useState } from 'react';

import {
  workshopPackageModerationHttpResponseCodec,
} from '@/modules/moderation/domain';
import {
  presentWorkshopMutationFailure,
  sendWorkshopMutation,
} from '@/modules/shell/ui';

import {
  buildPackageModerationMutation,
  canonicalizeAdministrationReason,
  packageModerationTransition,
} from './commands';
import { useAdministrationMutation } from './administration-mutation';
import {
  ModerationActionNotice,
  type ModerationActionNoticeState,
} from './moderation-action-notice';
import { assertModerationMutationOutcome } from './moderation-mutation-outcome';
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
  const { action, nextAvailability } = packageModerationTransition(availability);
  const reasonId = `package-reason-${packageRecordId}`;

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
      setError(translateCopy("packagemoderationaction.contentStatusCouldNotBeChangedCheckTheReason"));
      return;
    }

    setError(null);
    setNotice(null);
    const outcome = await mutation.run({
      action,
      availabilityRevision,
      availabilityUpdatedAt,
      packageId,
      reason,
    }, async (mutationId) => {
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
    });
    switch (outcome.status) {
      case 'committed':
        setOpen(false);
        setNotice(await outcome.reloaded
          ? { message: translateCopy("packagemoderationaction.statusRegisteredPublicDirectorySyncPending"), tone: 'success' }
          : {
              message: translateCopy("packagemoderationaction.statusRegisteredButTheLatestAdministrationDataCouldNot"),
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
          translateCopy("packagemoderationaction.contentStatusCouldNotBeChangedCheckTheReason"),
        ));
        return;
    }
  }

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
        onOpenChange={changeOpen}
        onSubmit={(event) => { void submit(event); }}
        open={!disabled && open}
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
      <ModerationActionNotice notice={notice} />
    </>
  );
}
