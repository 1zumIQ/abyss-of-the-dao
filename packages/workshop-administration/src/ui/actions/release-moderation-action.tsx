'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { selectMessage } from '@daoyuan/i18n/core';
import { messages } from '../work-messages';
import { messages as sharedMessages } from '../shared-messages';

import { Button } from '@daoyuan/ui/button';
import { Archive, BookOpen, Eye, EyeOff, EyeClosed } from 'lucide-react';
import type { ReactNode } from 'react';

import {
  WORKSHOP_MODERATION_REASON_MAX_LENGTH,
  workshopPackageReleaseModerationHttpResponseCodec,
} from '@daoyuan/workshop-governance/moderation/domain';
import { sendWorkshopMutation } from '@daoyuan/workshop-client/shell/client-http';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  buildPackageReleaseModerationMutation,
  releaseModerationTransition,
  type ReleaseAvailability,
} from './commands';
import { AdministrationNotice } from './administration-notice';
import { assertModerationMutationOutcome } from './moderation-mutation-outcome';
import { useModerationReasonAction } from './moderation-reason-action';
import { formatAdministrationDate } from '../format';
import { ModerationReasonDialog } from './moderation-reason-dialog';
import { moderationWorkOwner, type ModerationWork } from './moderation-target';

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
  publishedAt,
  releaseId,
  version,
  work,
}: Readonly<{
  availability: ReleaseAvailability;
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  children?: (trigger: ReleaseModerationTrigger) => ReactNode;
  disabled?: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  packageId: string;
  packageRecordId: string;
  publishedAt: string;
  releaseId: string;
  version: string;
  /** Names the version's work in the dialog's title and target card. */
  work: Pick<ModerationWork, 'publisherName' | 'title'>;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const sharedCopy = useTranslations(sharedMessages);
  const { action, nextAvailability, report } = releaseModerationTransition(availability);
  const withdrawing = action === 'yank';
  const reasonId = `release-reason-${releaseId}`;
  const targetLabel = `${work.title} v${version}`;
  const actionTitle = withdrawing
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
    report,
    request: (reason) => ({
      intent: {
        action,
        availabilityRevision,
        availabilityUpdatedAt,
        packageRecordId,
        releaseId,
        reason,
      },
      send: (mutationId) => runPromise(Effect.gen(function* () {
        const response = yield* awaitPort(sendWorkshopMutation({
          report,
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
        }));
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
      })),
    }),
  });

  const label = withdrawing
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
          variant={withdrawing ? 'destructive' : 'outline'}
        >
          {label}
        </Button>
      )}
      <ModerationReasonDialog
        confirmLabel={withdrawing ? translateCopy("releasemoderationaction.confirmWithdrawal") : translateCopy("packagemoderationaction.confirmRestoration")}
        confirmVariant={withdrawing ? 'destructive' : 'default'}
        description={translateCopy("releasemoderationaction.thisActionChangesOnlyWhetherThisVersionIsPublic")}
        effects={withdrawing
          ? [
              { icon: <EyeOff aria-hidden="true" />, text: translateCopy("releasemoderationaction.effectLeavesDirectory") },
              { icon: <BookOpen aria-hidden="true" />, text: translateCopy("releasemoderationaction.effectWikiHidden") },
              { icon: <Archive aria-hidden="true" />, text: translateCopy("releasemoderationaction.effectFilesKept") },
            ]
          : [
              { icon: <Eye aria-hidden="true" />, text: translateCopy("releasemoderationaction.effectReturns") },
              { icon: <EyeClosed aria-hidden="true" />, text: translateCopy("releasemoderationaction.effectUnlistedWorkStays") },
            ]}
        error={error}
        errorDetails={errorDetails}
        reasonInvalid={reasonInvalid}
        onOpenChange={changeOpen}
        onSubmit={(event) => { void submit(event); }}
        open={open}
        pending={pending}
        pendingLabel={sharedCopy("packagemoderationaction.submitting")}
        reasonDescription={translateCopy("packagemoderationaction.submissionChecksTheContentStateShownOnThisPage")}
        reasonId={reasonId}
        reasonLabel={withdrawing ? translateCopy("releasemoderationaction.withdrawalReason") : translateCopy("packagemoderationaction.restorationReason")}
        reasonMaxLength={WORKSHOP_MODERATION_REASON_MAX_LENGTH}
        reasonPlaceholder={withdrawing
          ? translateCopy("releasemoderationaction.withdrawalPlaceholder")
          : translateCopy("releasemoderationaction.restorationPlaceholder")}
        target={{
          title: targetLabel,
          context: translateCopy("moderationtarget.versionContext", {
            owner: moderationWorkOwner(work, locale),
            date: formatAdministrationDate(publishedAt, locale),
          }),
          cover: { toneKey: packageId },
          id: {
            copyLabel: translateCopy("releasegovernance.copyVersionId"),
            label: translateCopy("moderationtarget.versionId"),
            operation: 'copy-administration-release-id',
            value: releaseId,
          },
        }}
        title={withdrawing
          ? translateCopy("releasemoderationaction.withdrawVersionTitle", { value1: targetLabel })
          : translateCopy("releasemoderationaction.restoreVersionTitle", { value1: targetLabel })}
      />
      <AdministrationNotice notice={notice} />
    </>
  );
}
