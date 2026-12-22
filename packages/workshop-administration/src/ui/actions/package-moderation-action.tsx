'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { selectMessage } from '@daoyuan/i18n/core';
import { messages } from '../work-messages';
import { messages as sharedMessages } from '../shared-messages';

import { Button } from '@daoyuan/ui/button';
import { BookOpen, Eye, EyeOff, Layers, RotateCcw } from 'lucide-react';
import type { ReactNode } from 'react';

import {
  WORKSHOP_MODERATION_REASON_MAX_LENGTH,
  workshopPackageModerationHttpResponseCodec,
} from '@daoyuan/workshop-governance/moderation/domain';
import { sendWorkshopMutation } from '@daoyuan/workshop-client/shell/client-http';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  buildPackageModerationMutation,
  packageModerationTransition,
  type PackageAvailability,
} from './commands';
import { AdministrationNotice } from './administration-notice';
import { assertModerationMutationOutcome } from './moderation-mutation-outcome';
import { useModerationReasonAction } from './moderation-reason-action';
import { ModerationReasonDialog } from './moderation-reason-dialog';
import { moderationWorkContext, type ModerationWork } from './moderation-target';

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
  work,
}: Readonly<{
  availability: PackageAvailability;
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  children?: (trigger: PackageModerationTrigger) => ReactNode;
  disabled?: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  packageId: string;
  packageRecordId: string;
  /** Names the work in the dialog's title and target card. */
  work: ModerationWork;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const sharedCopy = useTranslations(sharedMessages);
  const { action, nextAvailability, report } = packageModerationTransition(availability);
  const unlisting = action === 'soft-delete';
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
    report,
    request: (reason) => ({
      intent: {
        action,
        availabilityRevision,
        availabilityUpdatedAt,
        packageId,
        reason,
      },
      send: (mutationId) => runPromise(Effect.gen(function* () {
        const response = yield* awaitPort(sendWorkshopMutation({
          report,
          ...buildPackageModerationMutation({
            availability,
            availabilityRevision,
            availabilityUpdatedAt,
            mutationId,
            packageRecordId,
            reason,
          }),
          operationLabel: unlisting ? translateCopy("packagemoderationaction.contentRemoval") : translateCopy("packagemoderationaction.contentRestoration"),
          responseSchema: workshopPackageModerationHttpResponseCodec.decodedSchema,
        }));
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
      })),
    }),
  });

  const trigger: PackageModerationTrigger = {
    action,
    disabled,
    label: unlisting ? translateCopy("packagemoderationaction.unlist") : translateCopy("packagemoderationaction.restore"),
    open: () => changeOpen(true),
  };

  return (
    <>
      {children ? children(trigger) : <PackageModerationButton {...trigger} targetLabel={work.title} />}
      <ModerationReasonDialog
        confirmLabel={unlisting ? translateCopy("packagemoderationaction.confirmUnlisting") : translateCopy("packagemoderationaction.confirmRestoration")}
        confirmVariant={unlisting ? 'destructive' : 'default'}
        description={unlisting
          ? translateCopy("packagemoderationaction.thisActionChangesOnlyWhetherThePackageIsPublic")
          : translateCopy("packagemoderationaction.restoreLead")}
        effects={unlisting
          ? [
              { icon: <EyeOff aria-hidden="true" />, text: translateCopy("packagemoderationaction.effectLeavesDirectory") },
              { icon: <BookOpen aria-hidden="true" />, text: translateCopy("packagemoderationaction.effectWikiHidden") },
              {
                icon: <RotateCcw aria-hidden="true" />,
                text: work.releaseCount === 1
                  ? translateCopy("packagemoderationaction.effectVersionsKeptOne")
                  : translateCopy("packagemoderationaction.effectVersionsKept", { count: work.releaseCount }),
              },
            ]
          : [
              { icon: <Eye aria-hidden="true" />, text: translateCopy("packagemoderationaction.effectReturnsToDirectory") },
              { icon: <BookOpen aria-hidden="true" />, text: translateCopy("packagemoderationaction.effectWikiPublic") },
              { icon: <Layers aria-hidden="true" />, text: translateCopy("packagemoderationaction.effectWithdrawnStay") },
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
        reasonLabel={unlisting ? translateCopy("packagemoderationaction.unlistingReason") : translateCopy("packagemoderationaction.restorationReason")}
        reasonMaxLength={WORKSHOP_MODERATION_REASON_MAX_LENGTH}
        reasonPlaceholder={unlisting
          ? translateCopy("packagemoderationaction.unlistingPlaceholder")
          : translateCopy("packagemoderationaction.restorationPlaceholder")}
        target={{
          title: work.title,
          context: moderationWorkContext(work, locale),
          cover: { toneKey: packageId },
          id: {
            copyLabel: translateCopy("packagegovernance.copyPackageId"),
            label: translateCopy("releasegovernance.packageId"),
            operation: 'copy-administration-package-id',
            value: packageId,
          },
        }}
        title={unlisting
          ? translateCopy("packagemoderationaction.unlistPackage", { value1: work.title })
          : translateCopy("packagemoderationaction.restorePackage", { value1: work.title })}
      />
      <AdministrationNotice notice={notice} />
    </>
  );
}
