'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/messages';


import { Button } from '@daoyuan/ui/button';
import { useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';

import {
  workshopPackageReleaseModerationHttpResponseCodec,
} from '@/modules/moderation/domain';
import {
  presentWorkshopMutationFailure,
  refreshWorkshopProjection,
  sendWorkshopMutation,
  WorkshopMutationError,
} from '@/modules/shell/ui';

import {
  buildPackageReleaseModerationMutation,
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
  const action = availability === 'available' ? 'yank' : 'restore';
  const reasonId = `release-reason-${releaseId}`;
  const targetLabel = `${packageId} v${version}`;

  function changeOpen(next: boolean) {
    if (disabled || pending) return;
    setOpen(next);
    setError(null);
    if (next) setNotice(null);
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || pendingSubmission.current) return;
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
    const fingerprint = JSON.stringify({
      action,
      availabilityRevision,
      availabilityUpdatedAt,
      packageRecordId,
      releaseId,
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
      const mutation = buildPackageReleaseModerationMutation({
        action,
        availability,
        availabilityRevision,
        availabilityUpdatedAt,
        mutationId: reusableIdentity.current.mutationId,
        packageRecordId,
        releaseId,
        reason,
      });
      const response = await sendWorkshopMutation({
        ...mutation,
        operationLabel: action === 'yank' ? translateCopy("releasemoderationaction.withdrawVersion") : translateCopy("releasemoderationaction.restoreVersion"),
        responseSchema:
          workshopPackageReleaseModerationHttpResponseCodec.decodedSchema,
      });
      assertModerationMutationOutcome({
        availability: action === 'yank' ? 'yanked' : 'available',
        availabilityRevision,
        availabilityUpdatedAt,
        mutationId: reusableIdentity.current.mutationId,
        packageId,
        packageRecordId,
        releaseId,
      }, {
        ...response.data.state,
        changed: response.data.changed,
        mutationId: response.data.mutationId,
      });
      reusableIdentity.current = null;
      setOpen(false);
      const refreshed = await refreshWorkshopProjection(onReadModelChanged);
      setNotice(refreshed
        ? {
            message: translateCopy("releasemoderationaction.versionStatusSavedPublicDirectorySyncPending"),
            tone: 'success',
          }
        : {
            message: translateCopy("releasemoderationaction.versionStatusSavedButTheLatestAdministrationDataCould"),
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
          translateCopy("releasemoderationaction.versionStatusCouldNotBeChangedCheckTheReason"),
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
        aria-label={`${action === 'yank' ? translateCopy("releasemoderationaction.withdraw") : translateCopy("packagemoderationaction.restore")} ${targetLabel}`}
        disabled={disabled}
        onClick={() => changeOpen(true)}
        type="button"
        variant={action === 'yank' ? 'destructive' : 'outline'}
      >
        {action === 'yank' ? translateCopy("releasemoderationaction.withdrawing") : translateCopy("packagemoderationaction.restoring")}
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
        reasonDescription={translateCopy("releasemoderationaction.submissionConfirmsThatThisVersionSStateHasNot")}
        reasonId={reasonId}
        reasonLabel={action === 'yank' ? translateCopy("releasemoderationaction.withdrawalReason") : translateCopy("packagemoderationaction.restorationReason")}
        targetLabel={targetLabel}
        title={action === 'yank' ? translateCopy("releasemoderationaction.withdrawVersion") : translateCopy("releasemoderationaction.restoreVersion")}
      />
      <ModerationActionNotice notice={notice} />
    </>
  );
}
