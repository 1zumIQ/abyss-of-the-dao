'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/messages';


import { Button } from '@daoyuan/ui/button';
import { useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';

import {
  workshopPackageModerationHttpResponseCodec,
} from '@/modules/moderation/domain';
import {
  presentWorkshopMutationFailure,
  refreshWorkshopProjection,
  sendWorkshopMutation,
  WorkshopMutationError,
} from '@/modules/shell/ui';

import {
  buildPackageModerationMutation,
  canonicalizeAdministrationReason,
} from './commands';
import { administrationConflictPresentation } from './administration-conflict-presentation';
import {
  ModerationActionNotice,
  type ModerationActionNoticeState,
} from './moderation-action-notice';
import {
  assertModerationMutationOutcome,
  WORKSHOP_MUTATION_OUTCOME_MISMATCH,
} from './moderation-mutation-outcome';
import { ModerationReasonDialog } from './moderation-reason-dialog';

type ReusableMutationIdentity = Readonly<{
  fingerprint: string;
  mutationId: string;
}>;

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
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const pendingSubmission = useRef(false);
  const reusableIdentity = useRef<ReusableMutationIdentity | null>(null);
  const [open, setOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && open) setOpen(false);
  }
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<ModerationActionNoticeState | null>(null);
  const action = availability === 'available' ? 'soft-delete' : 'restore';
  const reasonId = `package-reason-${packageRecordId}`;

  function changeOpen(next: boolean) {
    if (disabled || pending) return;
    setOpen(next);
    setError(null);
    if (next) setNotice(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || pendingSubmission.current) return;
    const form = event.currentTarget;
    const rawReason = new FormData(form).get('reason');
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
    const fingerprint = JSON.stringify({
      action,
      availabilityRevision,
      availabilityUpdatedAt,
      packageId,
      reason,
    });
    if (reusableIdentity.current?.fingerprint !== fingerprint) {
      reusableIdentity.current = { fingerprint, mutationId: uuidV7() };
    }

    pendingSubmission.current = true;
    setPending(true);
    setError(null);
    setNotice(null);
    try {
      const mutation = buildPackageModerationMutation({
        action,
        availability,
        availabilityRevision,
        availabilityUpdatedAt,
        mutationId: reusableIdentity.current.mutationId,
        packageRecordId,
        reason,
      });
      const response = await sendWorkshopMutation({
        ...mutation,
        operationLabel: action === 'soft-delete' ? translateCopy("packagemoderationaction.contentRemoval") : translateCopy("packagemoderationaction.contentRestoration"),
        responseSchema: workshopPackageModerationHttpResponseCodec.decodedSchema,
      });
      assertModerationMutationOutcome({
        availability: action === 'soft-delete' ? 'withdrawn' : 'available',
        availabilityRevision,
        availabilityUpdatedAt,
        mutationId: reusableIdentity.current.mutationId,
        packageId,
        packageRecordId,
      }, {
        ...response.data.state,
        changed: response.data.changed,
        mutationId: response.data.mutationId,
      });
      reusableIdentity.current = null;
      setOpen(false);
      const refreshed = await refreshWorkshopProjection(onReadModelChanged);
      setNotice(refreshed
        ? { message: translateCopy("packagemoderationaction.statusRegisteredPublicDirectorySyncPending"), tone: 'success' }
        : {
            message: translateCopy("packagemoderationaction.statusRegisteredButTheLatestAdministrationDataCouldNot"),
            tone: 'error',
          });
    } catch (mutationError) {
      const conflict = administrationConflictPresentation(mutationError, locale);
      const outcomeMismatch = mutationError instanceof WorkshopMutationError
        && mutationError.code === WORKSHOP_MUTATION_OUTCOME_MISMATCH;
      if (!(mutationError instanceof WorkshopMutationError && mutationError.outcomeUnknown)) {
        reusableIdentity.current = null;
      }
      if (conflict !== null || outcomeMismatch) {
        setOpen(false);
        setError(null);
        setNotice({
          message: outcomeMismatch
            ? mutationError.message
            : conflict!.message,
          tone: 'error',
        });
        await refreshWorkshopProjection(onReadModelChanged);
      } else {
        setError(presentWorkshopMutationFailure(
          mutationError,
          translateCopy("packagemoderationaction.contentStatusCouldNotBeChangedCheckTheReason"),
        ));
      }
    } finally {
      pendingSubmission.current = false;
      setPending(false);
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
