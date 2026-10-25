'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/editor/messages';


import { useState } from 'react';
import { Button } from '@daoyuan/ui/button';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import {
  WorkshopModal, WorkshopModalClose, WorkshopModalContent,
  WorkshopModalTitle, WorkshopModalDescription,
  WorkshopOverlayHeader, WorkshopOverlayBody, WorkshopOverlayFooter,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';

import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import { presentDraftSaveMessage } from '../failures';
import {
  useDraftCoordinatorSelector,
  useDraftDiscardAndReload,
  useDraftSavePendingChanges,
  type DraftCoordinatorSnapshot,
} from '../state';

function getStateCopy(locale: Locale = DEFAULT_LOCALE) {
  return {
  clean: translate(messages, locale, "compactStateCopy.saved"),
  dirty: translate(messages, locale, "editorsectionnav.unsavedChanges"),
  saving: translate(messages, locale, "compactStateCopy.saving"),
  reconciling: translate(messages, locale, "stateCopy.confirmingChanges"),
  conflict: translate(messages, locale, "compactStateCopy.reloadRequired"),
  error: translate(messages, locale, "stateCopy.saveFailedClickToRetry"),
} as const;
}




type SaveState = keyof ReturnType<typeof getStateCopy>;

function selectSaveState(snapshot: DraftCoordinatorSnapshot): SaveState {
  const sectionStates = Object.values(snapshot.sections);
  return snapshot.blocked
    ? 'conflict'
    : sectionStates.find(({ state }) => state === 'saving')?.state
      ?? sectionStates.find(({ state }) => state === 'reconciling')?.state
      ?? sectionStates.find(({ state }) => state === 'error')?.state
      ?? sectionStates.find(({ state }) => state === 'dirty')?.state
      ?? 'clean';
}

function selectSaveFailure(snapshot: DraftCoordinatorSnapshot) {
  const failures = Object.values(snapshot.sections).filter(({ state, message }) => (
    (state === 'error' || state === 'conflict') && message
  ));
  return failures.find(({ code }) => code === 'MUTABLE_DRAFT_QUOTA_EXCEEDED')
    ?? failures.find(({ code, failureId }) => code || failureId)
    ?? failures[0]
    ?? null;
}

export interface AutosaveStatusProps {
  /** Compact variant for the narrow top bar on small viewports. */
  compact?: boolean;
}

export function AutosaveStatus({ compact = false }: AutosaveStatusProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const COMPACT_STATE_COPY = {
  clean: translateCopy("compactStateCopy.saved"),
  dirty: translateCopy("compactStateCopy.notSaved"),
  saving: translateCopy("compactStateCopy.saving"),
  reconciling: translateCopy("compactStateCopy.confirming"),
  conflict: translateCopy("compactStateCopy.reloadRequired"),
  error: translateCopy("compactStateCopy.retrySave"),
} as const satisfies Record<keyof ReturnType<typeof getStateCopy>, string>;
  const currentState = useDraftCoordinatorSelector(selectSaveState);
  const failure = useDraftCoordinatorSelector(selectSaveFailure);
  const message = presentDraftSaveMessage(failure?.message, locale);
  const quotaExceeded = failure?.code === 'MUTABLE_DRAFT_QUOTA_EXCEEDED';
  const [failureOpen, setFailureOpen] = useState(false);
  const discardAndReload = useDraftDiscardAndReload();
  const savePendingChanges = useDraftSavePendingChanges();
  const [conflictOpen, setConflictOpen] = useState(false);
  const stateCopy = compact ? COMPACT_STATE_COPY : getStateCopy(locale);
  const blockedLabel = failure?.code === 'DRAFT_REVISION_CONFLICT'
    ? translateCopy("autosavestatus.versionConflict")
    : getStateCopy(locale).conflict;

  const requestSave = () => {
    void savePendingChanges().catch(() => undefined);
  };

  return (
    <>
      <div
        className={compact ? 'c-ed-save c-ed-save--compact' : 'c-ed-save'}
        data-state={currentState}
        role={currentState === 'conflict' || currentState === 'error' ? 'alert' : 'status'}
        aria-live="polite"
        title={currentState === 'conflict' ? blockedLabel : currentState === 'error' && message ? message : getStateCopy(locale)[currentState]}
      >
        <span className="c-ed-save__dot" aria-hidden="true" />
        {currentState === 'dirty' ? (
          <button
            type="button"
            className="c-ed-save__action"
            aria-label={translateCopy("autosavestatus.saveChangesNow")}
            onClick={requestSave}
          >
            {stateCopy.dirty}
          </button>
        ) : currentState === 'error' ? (
          <button
            type="button"
            className="c-ed-save__action"
            aria-label={quotaExceeded ? translateCopy("autosavestatus.savingIsLimitedByYourQuotaViewSolutions") : getStateCopy(locale).error}
            onClick={quotaExceeded ? () => setFailureOpen(true) : requestSave}
          >
            {quotaExceeded ? translateCopy("autosavestatus.insufficientQuota") : stateCopy.error}
          </button>
        ) : currentState === 'conflict' ? (
          <button
            type="button"
            className="c-ed-save__action"
            aria-label={blockedLabel}
            onClick={() => setConflictOpen(true)}
          >
            {blockedLabel}
          </button>
        ) : (
          <span className="c-ed-save__label">{stateCopy[currentState]}</span>
        )}
        {(currentState === 'error' && !quotaExceeded) || currentState === 'conflict' ? (
          <button
            type="button"
            className="c-ed-save__action"
            aria-label={translateCopy("autosavestatus.viewSaveFailureDetails")}
            onClick={() => setFailureOpen(true)}
          >
            {compact ? translateCopy("autosavestatus.details") : translateCopy("autosavestatus.viewFailureDetails")}
          </button>
        ) : null}
      </div>
      <WorkshopModal
        open={failureOpen && (currentState === 'error' || currentState === 'conflict')}
        onOpenChange={setFailureOpen}
      >
        <WorkshopModalContent>
          <WorkshopOverlayHeader>
            <WorkshopModalTitle>{currentState === 'conflict' ? translateCopy("autosavestatus.reloadTheDraft") : quotaExceeded ? translateCopy("autosavestatus.insufficientUnpublishedContentQuota") : translateCopy("autosavestatus.saveDidNotComplete")}</WorkshopModalTitle>
            <WorkshopModalDescription>
              {message} {currentState === 'conflict'
                ? translateCopy("autosavestatus.keepYourInputAndConfirmBeforeReloadingTheDraft")
                : translateCopy("autosavestatus.yourUnsavedChangesRemainOnThisPageDoNot")}
            </WorkshopModalDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody>
            <FailureDetails
              failureId={failure?.failureId}
              code={failure?.code}
              operation={failure?.operation}
              stage={failure?.stage}
              httpStatus={failure?.httpStatus}
              outcome={failure?.outcome}
            />
          </WorkshopOverlayBody>
          <WorkshopOverlayFooter>
            <WorkshopModalClose asChild><Button variant="outline">{currentState === 'conflict' ? translateCopy("autosavestatus.returnToDraft") : translateCopy("autosavestatus.continueEditing")}</Button></WorkshopModalClose>
            {currentState === 'error' ? (
              <Button type="button" onClick={() => { setFailureOpen(false); requestSave(); }}>
                {quotaExceeded ? translateCopy("autosavestatus.quotaFreedSaveAgain") : translateCopy("autosavestatus.saveAgain")}
              </Button>
            ) : null}
          </WorkshopOverlayFooter>
        </WorkshopModalContent>
      </WorkshopModal>
      <ConfirmDialog
        open={conflictOpen}
        onOpenChange={setConflictOpen}
        title={translateCopy("autosavestatus.reloadTheDraft")}
        description={translateCopy("autosavestatus.reloadingRetrievesTheLatestContentAndDiscardsUnsavedChanges")}
        confirmLabel={translateCopy("autosavestatus.reload")}
        destructive
        onConfirm={discardAndReload}
      />
    </>
  );
}
