'use client';
import { workshopPackageLocalNameOf } from '@daoyuan/content/workshop-identity';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { Button } from '@daoyuan/ui/button';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import type { Route } from 'next';
import { useState } from 'react';
import { useSWRConfig } from 'swr';

import type {
  WorkshopAuthoringDashboardActionV1,
  WorkshopAuthoringDashboardPackageV1,
} from '@daoyuan/editor/authoring/domain';
import { packagePageRoute } from '@daoyuan/registry/domain/presentation';
import { refreshWorkshopProjection } from '@daoyuan/workshop-client/shell/client-http';
import {
  NavigationLink,
} from '@daoyuan/workshop-client/shell/NavigationLink';
import {
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';
import { Dialog, DialogClose } from '@daoyuan/ui/dialog';

import {
  createNextVersionDraft,
  createRejectedRevision,
  deleteUnpublishedPackage,
  getSubmissionRejection,
} from '../api/packages';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { presentAuthoringFailureNotice, workshopAuthoringFailureDetails } from '../failures';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { useOpenCreatedDraft } from '../open-created-draft';
import { draftEditorPath } from '../routes';
import {
  ActionMenu,
  ActionMenuItem,
  ActionMenuSeparator,
} from './ActionMenu';
import { formatAbsoluteTime, formatRelativeTime } from './format';
import { authoringDataInvalidations } from '../data-keys';

type FailureMessage = Readonly<{ error: unknown; fallbackKey: keyof typeof messages.en; operation: string }>
  | Readonly<{ messageKey: keyof typeof messages.en; details?: WorkshopFailureDetailsData }>;

type PendingAction = 'next_version' | 'revise' | 'delete' | null;

function actionHref(
  action: Exclude<WorkshopAuthoringDashboardActionV1, { kind: 'next_version' | 'revise' }>,
  item: WorkshopAuthoringDashboardPackageV1,
): Route {
  switch (action.kind) {
    case 'edit':
      return draftEditorPath(action.draftId, 'basic');
    case 'validation':
      return draftEditorPath(action.draftId, 'release');
    case 'review':
      return draftEditorPath(action.draftId, 'release');
    case 'publication':
      return draftEditorPath(action.draftId, 'release');
    case 'release':
      return packagePageRoute(item.packageId);
  }
}



export interface PackageActionsProps {
  item: WorkshopAuthoringDashboardPackageV1;
  disabled?: boolean;
  showDeleteAction?: boolean;
}

export function PackageActions({ item, disabled = false, showDeleteAction = true }: PackageActionsProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const ACTION_LABELS: Readonly<Record<WorkshopAuthoringDashboardActionV1['kind'], string>> = {
  edit: translateCopy("actionLabels.continueEditing"),
  validation: translateCopy("actionLabels.viewValidationProgress"),
  review: translateCopy("actionLabels.viewReviewStatus"),
  revise: translateCopy("actionLabels.addressRejection"),
  publication: translateCopy("actionLabels.viewPublicationStatus"),
  release: translateCopy("actionLabels.viewPublishedVersion"),
  next_version: translateCopy("dashboardpackageactions.edit"),
};
  const { mutate } = useSWRConfig();
  const { openCreatedDraft, openReplayableCreatedDraft } = useOpenCreatedDraft();
  const [pending, setPending] = useState<PendingAction>(null);
  const [message, setMessage] = useState<FailureMessage | null>(null);
  const renderedMessage = presentAuthoringFailureNotice(message, messages, locale);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && deleteOpen) setDeleteOpen(false);
  }
  const [deleteError, setDeleteError] = useState<FailureMessage | null>(null);
  const renderedDeleteError = presentAuthoringFailureNotice(deleteError, messages, locale);
  const failureDetails = (failure: FailureMessage | null) => failure === null ? null
    : 'error' in failure ? workshopAuthoringFailureDetails(failure.error, failure.operation)
      : failure.details ?? null;
  const messageDetails = failureDetails(message);
  const deleteDetails = failureDetails(deleteError);
  const [copied, setCopied] = useState(false);
  const [showProfileId, setShowProfileId] = useState(false);

  const primaryAction = item.actions[0] ?? null;
  const nextVersionAction = item.actions.find(
    (action): action is Extract<WorkshopAuthoringDashboardActionV1, { kind: 'next_version' }> => (
      action.kind === 'next_version'
    ),
  );
  const rejection = item.stage === 'rejected' ? item.latestRejection : null;
  const createdByProfileId = item.createdByProfileId;
  // Deletion matches server preconditions: never published (latestRelease is null) and a mutable draft.
  const deletable = showDeleteAction
    && item.stage === 'draft'
    && item.latestRelease === null
    && !item.isReadOnly;
  // Rejected rows place the revision action in the summary instead of repeating it in the action area.
  const primaryInRejection = rejection !== null && primaryAction?.kind === 'revise';

  function nextVersion(packageRecordId: string) {
    return runPromise(Effect.gen(function* () {
      if (disabled) return;
      setPending('next_version');
      setMessage(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(openReplayableCreatedDraft(
          `next-version:${packageRecordId}`,
          (clientRequestId) => createNextVersionDraft(packageRecordId, clientRequestId),
        ));
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setMessage({ error, fallbackKey: "dashboardpackageactions.theEditorCouldNotBeOpened", operation: 'create_next_version' });
        })),
        Effect.ensuring(Effect.sync(() => {
          setPending(null);
        })),
      );
    }));
  }

  function revise(submissionId: string) {
    return runPromise(Effect.gen(function* () {
      if (disabled) return;
      setPending('revise');
      setMessage(null);
      yield* Effect.gen(function* () {
        const rejectionDetails = yield* awaitPort(getSubmissionRejection(submissionId));
        yield* awaitPort(openCreatedDraft(() => createRejectedRevision(
          submissionId,
          rejectionDetails.revisionCasToken,
        )));
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setMessage({ error, fallbackKey: "dashboardpackageactions.aRevisionDraftCouldNotBeCreated", operation: 'create_rejected_revision' });
        })),
        Effect.ensuring(Effect.sync(() => {
          setPending(null);
        })),
      );
    }));
  }

  function removePackage() {
    return runPromise(Effect.gen(function* () {
      if (disabled) return;
      setPending('delete');
      setDeleteError(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(deleteUnpublishedPackage(item.packageRecordId));
        setDeleteOpen(false);
        const refreshed = yield* awaitPort(refreshWorkshopProjection(() => Promise.all(
          authoringDataInvalidations.packageChanged()
            .map((key) => mutate(key)),
        )));
        if (!refreshed) {
          // The deletion committed; only the list refresh failed.
          setMessage({
            messageKey: "dashboardpackageactions.theDraftWasDeletedButTheWorkListCould",
            details: { operation: 'delete_unpublished_package', stage: 'refresh', outcome: 'committed' },
          });
        }
        setPending(null);
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setDeleteError({ error, fallbackKey: "dashboardpackageactions.theDraftCouldNotBeDeleted", operation: 'delete_unpublished_package' });
          setPending(null);
        })),
      );
    }));
  }

  function copyProfileId(profileId: string) {
    return runPromise(Effect.gen(function* () {
      setCopied(false);
      const result = yield* awaitPort(writeClipboardText(profileId, { operation: 'copy-creator-profile-id' }));
      setCopied(result.ok);
      // If every copy method fails, show the value for manual selection and copying.
      setShowProfileId(!result.ok);
    }));
  }

  function renderPrimary(action: WorkshopAuthoringDashboardActionV1) {
    if (action.kind === 'next_version' || action.kind === 'revise') {
      const isPending = pending === action.kind;
      return (
        <Button
          type="button"
          size="sm"
          className="c-action-button"
          aria-busy={isPending}
          title={isPending ? translateCopy("dashboardpackageactions.opening") : undefined}
          disabled={disabled || pending !== null}
          onClick={() => {
            if (action.kind === 'next_version') {
              void nextVersion(action.packageRecordId);
              return;
            }
            void revise(action.submissionId);
          }}
        >
          <span>{ACTION_LABELS[action.kind]}</span>
          {isPending ? <LoadingIcon className="c-action-button__pending" /> : null}
        </Button>
      );
    }
    return (
      <Button asChild size="sm">
        <NavigationLink href={actionHref(action, item)}>
          {ACTION_LABELS[action.kind]}
        </NavigationLink>
      </Button>
    );
  }

  return (
    <>
      <div className="c-dashboard-row__actions">
        {primaryAction && !primaryInRejection ? renderPrimary(primaryAction) : null}
        <ActionMenu disabled={disabled} label={translateCopy("dashboardpackageactions.moreActionsFor", { value1: String(item.displayName || item.slug) })}>
          {item.latestRelease ? (
            <ActionMenuItem asChild>
              <NavigationLink href={packagePageRoute(item.packageId)}>
                {translateCopy("dashboardpackageactions.viewPublicPage")}</NavigationLink>
            </ActionMenuItem>
          ) : (
            <ActionMenuItem disabled>
              {translateCopy("dashboardpackageactions.viewPublicPageNotYetPublished")}</ActionMenuItem>
          )}
          {nextVersionAction && item.stage === 'published' ? (
            <ActionMenuItem
              disabled={disabled || pending !== null}
              onSelect={() => {
                void nextVersion(nextVersionAction.packageRecordId);
              }}
            >
              {pending === 'next_version' ? translateCopy("dashboardpackageactions.opening") : translateCopy("dashboardpackageactions.edit")}
            </ActionMenuItem>
          ) : null}
          {createdByProfileId ? (
            <ActionMenuItem
              onSelect={(event) => {
                event.preventDefault();
                void copyProfileId(createdByProfileId);
              }}
            >
              {translateCopy("dashboardpackageactions.copyCreatorProfileId")}</ActionMenuItem>
          ) : null}
          {copied ? <p className="c-menu__note">{translateCopy("dashboardpackageactions.copiedToClipboard")}</p> : null}
          {showProfileId && createdByProfileId ? (
            <p className="c-menu__note c-mono">{createdByProfileId}</p>
          ) : null}
          {deletable ? (
            <>
              <ActionMenuSeparator />
              <ActionMenuItem
                className="c-menu__item--danger"
                onSelect={() => {
                  setDeleteError(null);
                  setDeleteOpen(true);
                }}
              >
                {translateCopy("dashboardpackageactions.deleteWork")}</ActionMenuItem>
            </>
          ) : null}
        </ActionMenu>
        {message ? (
          <p className="c-feedback-text c-dashboard-message" data-tone="error" role="alert">{renderedMessage}</p>
        ) : null}
        {messageDetails ? <FailureDetails {...messageDetails} packageId={item.packageId} /> : null}
      </div>
      {rejection ? (
        <div className="c-workshop-notice c-dashboard-rejection" data-tone="error">
          <div className="c-dashboard-rejection__head">
            <span className="c-dashboard-rejection__meta">
              {translateCopy("dashboardpackageactions.rejectedAt", { value1: formatRelativeTime(rejection.decidedAt, undefined, locale) })}
              <span className="c-faint"> ({formatAbsoluteTime(rejection.decidedAt, locale)})</span>
            </span>
            {primaryAction?.kind === 'revise' ? renderPrimary(primaryAction) : null}
          </div>
          <p className="c-dashboard-rejection__reason">{rejection.reasonExcerpt}</p>
        </div>
      ) : null}
      <Dialog open={!disabled && deleteOpen} onOpenChange={setDeleteOpen}>
        <WorkshopModalContent>
          <WorkshopOverlayHeader>
            <WorkshopModalTitle>{translateCopy("deleteWork2")}</WorkshopModalTitle>
            <WorkshopModalDescription>
              {translateCopy("dashboardpackageactions.hasNeverBeenPublishedDeletionCannotBeUndoneIts", { value1: item.displayName || item.slug })}</WorkshopModalDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody>
            <p className="c-dashboard-dialog__id c-mono c-faint">{translateCopy("dashboardpackageactions.packageIdentifier")}{workshopPackageLocalNameOf(item.packageId)}</p>
            {deleteError ? (
              <p className="c-feedback-text c-dashboard-message" data-tone="error" role="alert">
                {renderedDeleteError}
              </p>
            ) : null}
            {deleteDetails ? <FailureDetails {...deleteDetails} packageId={item.packageId} /> : null}
          </WorkshopOverlayBody>
          <WorkshopOverlayFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">{translateCopy("dashboardpackageactions.cancel")}</Button>
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              disabled={disabled || pending === 'delete'}
              onClick={() => void removePackage()}
            >
              {pending === 'delete' ? translateCopy("dashboardpackageactions.deleting") : translateCopy("dashboardpackageactions.confirmDeletion")}
            </Button>
          </WorkshopOverlayFooter>
        </WorkshopModalContent>
      </Dialog>
    </>
  );
}
