'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/messages';


import { Button } from '@daoyuan/ui/button';
import { useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';
import { z } from 'zod';

import {
  cleanupReprocessCommandCodec,
  WorkshopCleanupAdministrationSchemaVersion,
  workshopCleanupReprocessResultSchema,
} from '@/modules/administration/domain';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { HighRiskConfirmDialog } from '@daoyuan/workshop-client/shell/HighRiskConfirmDialog';
import {
  presentWorkshopMutationFailure,
  refreshWorkshopProjection,
  sendWorkshopMutation,
  workshopMutationFailureDetails,
  WorkshopMutationError,
} from '@daoyuan/workshop-client/shell/client-http';
import type { WorkshopMutationFailureDetails } from '@daoyuan/workshop-client/shell/client-http';

const cleanupReprocessUiResponseSchema = z.object({
  schemaVersion: z.literal(WorkshopCleanupAdministrationSchemaVersion),
  data: z.object({ result: workshopCleanupReprocessResultSchema }),
});



export function CleanupReprocessAction({
  disabled = false,
  onReadModelChanged,
  pathname,
  scheduling,
  targetLabel,
}: Readonly<{
  disabled?: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
  pathname: string;
  scheduling: boolean;
  targetLabel: string;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const resultMessages = Object.freeze({
  completed: translateCopy("resultmessages.thisCleanupTaskHasAlreadyCompleted"),
  already_scheduled: translateCopy("resultmessages.thisCleanupTaskHasAlreadyBeenRescheduled"),
  reprocessing_scheduled: translateCopy("resultmessages.reprocessingScheduled"),
});
  const trigger = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  const clientRequestId = useRef<string | null>(null);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && confirmationOpen) setConfirmationOpen(false);
  }
  const [pending, setPending] = useState(false);
  const [committed, setCommitted] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<WorkshopMutationFailureDetails | null>(null);

  async function reprocess(): Promise<void> {
    if (disabled || scheduling || committed || submitting.current) return;
    submitting.current = true;
    clientRequestId.current ??= uuidV7();
    setPending(true);
    setMessage(null);
    setFailure(null);
    try {
      const response = await sendWorkshopMutation({
        pathname,
        body: cleanupReprocessCommandCodec.encode({
          clientRequestId: clientRequestId.current,
        }),
        responseSchema: cleanupReprocessUiResponseSchema,
        operationLabel: translateCopy("cleanupreprocessaction.cleanupReprocessing"),
      });
      setCommitted(true);
      const committedMessage = resultMessages[response.data.result];
      const refreshed = await refreshWorkshopProjection(onReadModelChanged);
      setMessage(refreshed
        ? committedMessage
        : translateCopy("cleanupreprocessaction.theLatestStateCouldNotBeLoadedReloadThe", { value1: String(committedMessage) }));
    } catch (error) {
      if (!(error instanceof WorkshopMutationError && error.outcomeUnknown)) {
        clientRequestId.current = null;
        await refreshWorkshopProjection(onReadModelChanged);
      }
      setMessage(presentWorkshopMutationFailure(
        error,
        translateCopy("cleanupreprocessaction.reprocessingWasNotRegisteredReloadTheStateAndRetry"),
        locale,
      ));
      setFailure(workshopMutationFailureDetails(error, 'administration_cleanup_reprocess'));
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  const unavailable = disabled || scheduling || committed;
  return (
    <div className="c-review-actions">
      <Button
        disabled={unavailable || pending}
        onClick={() => setConfirmationOpen(true)}
        ref={trigger}
        type="button"
        variant="outline"
      >
        {scheduling ? translateCopy("cleanupreprocessaction.scheduling") : pending ? translateCopy("scheduling2") : committed ? translateCopy("cleanupreprocessaction.registered") : translateCopy("cleanupreprocessaction.reprocess")}
      </Button>
      {message ? <p aria-live="polite" className="c-feedback-text">{message}</p> : null}
      {failure ? <FailureDetails {...failure} /> : null}
      <HighRiskConfirmDialog
        busy={pending}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          trigger.current?.focus();
        }}
        onConfirm={() => {
          if (unavailable) return;
          setConfirmationOpen(false);
          void reprocess();
        }}
        onOpenChange={(open) => {
          if (unavailable) {
            setConfirmationOpen(false);
            return;
          }
          if (!pending) setConfirmationOpen(open);
        }}
        open={!unavailable && confirmationOpen}
        policy={{
          title: translateCopy("cleanupreprocessaction.reprocessCleanupTask"),
          confirmLabel: translateCopy("cleanupreprocessaction.confirmReprocessing"),
          targetLabel,
          consequence: translateCopy("cleanupreprocessaction.theSystemRechecksThisTaskAndRegistersNewBackground"),
          irreversibility: translateCopy("cleanupreprocessaction.successfulRegistrationCreatesAPermanentSecurityAuditRecordIt"),
        }}
      />
    </div>
  );
}
