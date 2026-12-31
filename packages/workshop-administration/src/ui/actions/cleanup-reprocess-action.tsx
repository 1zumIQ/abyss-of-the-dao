'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { selectMessage } from '@daoyuan/i18n/core';
import { messages } from '../cleanup-messages';


import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { useRef, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';
import * as z from 'zod';

import {
  cleanupReprocessCommandCodec,
  type workshopCleanupReprocessResultSchema,
} from '@daoyuan/workshop-administration/domain';
import { HighRiskConfirmDialog } from '@daoyuan/workshop-client/shell/HighRiskConfirmDialog';
import type { WorkshopRequestReport } from '@daoyuan/workshop-client/data';
import {
  refreshWorkshopProjection,
  sendWorkshopMutation,
  workshopMutationFailureDetails,
  WorkshopMutationError,
} from '@daoyuan/workshop-client/shell/client-http';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { AdministrationNotice, reloadedAdministrationNotice, type AdministrationNoticeState } from './administration-notice';

/**
 * A lane's own reprocess response codec. Lanes answer at different schema
 * versions, so the action never assumes one.
 */
export type CleanupReprocessResponseSchema = z.ZodType<Readonly<{
  data: Readonly<{ result: z.infer<typeof workshopCleanupReprocessResultSchema> }>;
}>>;

/** Whether the row records a failure after `since`; both are ISO instants, null when none is known. */
function failedSince(latest: string | null, since: string | null): boolean {
  return latest !== null && (since === null || Date.parse(latest) > Date.parse(since));
}

export function CleanupReprocessAction({
  disabled = false,
  latestFailureAt = null,
  onReadModelChanged,
  pathname,
  report,
  responseSchema,
  scheduling,
  targetLabel,
}: Readonly<{
  disabled?: boolean;
  /** The row's latest recorded failure, for lanes that record one. */
  latestFailureAt?: string | null;
  onReadModelChanged?: () => void | Promise<unknown>;
  pathname: string;
  /** The lane's own reprocess handler. */
  report: WorkshopRequestReport;
  responseSchema: CleanupReprocessResponseSchema;
  scheduling: boolean;
  targetLabel: string;
}>) {
  const translateCopy = useTranslations(messages);
  const trigger = useRef<HTMLButtonElement>(null);
  const submitting = useRef(false);
  /**
   * The request ID of the current attempt and the failure it answers. An unconfirmed outcome
   * replays it; a failure recorded after it starts a new attempt.
   */
  const clientRequestId = useRef<Readonly<{ id: string; failureAt: string | null }> | null>(null);
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && confirmationOpen) setConfirmationOpen(false);
  }
  const [pending, setPending] = useState(false);
  /** The failure a registered attempt answered; null while no attempt is registered. */
  const [registered, setRegistered] = useState<Readonly<{ failureAt: string | null }> | null>(null);
  const [message, setMessage] = useState<AdministrationNoticeState | null>(null);
  // A failure recorded after the registered attempt shows that it ran and failed again, so the row
  // offers a new retry. An attempt still sending or scheduling stays protected.
  if (registered && !pending && !scheduling && failedSince(latestFailureAt, registered.failureAt)) {
    setRegistered(null);
    setMessage(null);
  }
  const committed = registered !== null;

  function reprocess(): Promise<void> {
    return runPromise(Effect.gen(function* () {
      if (disabled || scheduling || committed || submitting.current) return;
      submitting.current = true;
      if (!clientRequestId.current || failedSince(latestFailureAt, clientRequestId.current.failureAt)) {
        clientRequestId.current = { id: uuidV7(), failureAt: latestFailureAt };
      }
      const attempt = clientRequestId.current;
      setPending(true);
      setMessage(null);
      yield* Effect.gen(function* () {
        const response = yield* portStep(() => sendWorkshopMutation({
          report,
          pathname,
          body: cleanupReprocessCommandCodec.encode({
            clientRequestId: attempt.id,
          }),
          responseSchema,
          operationLabel: translateCopy("cleanupreprocessaction.cleanupReprocessing"),
        }));
        setRegistered({ failureAt: attempt.failureAt });
        const committedMessage = selectMessage(messages, response.data.result === 'completed'
          ? 'resultmessages.thisCleanupTaskHasAlreadyCompleted'
          : response.data.result === 'already_scheduled' ? 'resultmessages.thisCleanupTaskHasAlreadyBeenRescheduled'
            : 'resultmessages.reprocessingScheduled');
        const refreshed = yield* portStep(() => refreshWorkshopProjection(onReadModelChanged));
        setMessage(reloadedAdministrationNotice(refreshed, { text: committedMessage, tone: 'success' }, {
          reloadFailed: selectMessage(messages, 'cleanupreprocessaction.theLatestStateCouldNotBeLoadedReloadThe'),
          report,
        }));
      }).pipe(
        Effect.catch((error) => Effect.gen(function* () {
          if (!(error instanceof WorkshopMutationError && error.outcomeUnknown)) {
            clientRequestId.current = null;
            yield* portStep(() => refreshWorkshopProjection(onReadModelChanged));
          }
          const fallback = selectMessage(messages, 'cleanupreprocessaction.reprocessingWasNotRegisteredReloadTheStateAndRetry');
          setMessage({ text: fallback, error, tone: 'error',
            details: workshopMutationFailureDetails(error, report) });
        })),
        Effect.ensuring(Effect.sync(() => {
          submitting.current = false;
          setPending(false);
        })),
      );
    }));
  }

  const unavailable = disabled || scheduling || committed;
  // A task the server is already scheduling says so in place of a retry nobody can press.
  if (scheduling && !pending && !committed) {
    return (
      <div className="c-review-actions">
        <Badge variant="info">{translateCopy("cleanupreprocessaction.scheduling")}</Badge>
        <AdministrationNotice notice={message} />
      </div>
    );
  }
  return (
    <div className="c-review-actions">
      <Button
        disabled={unavailable || pending}
        onClick={() => setConfirmationOpen(true)}
        ref={trigger}
        size="sm"
        type="button"
        variant="outline"
      >
        {pending ? translateCopy("scheduling2") : committed ? translateCopy("cleanupreprocessaction.registered") : translateCopy("cleanupreprocessaction.reprocess")}
      </Button>
      <AdministrationNotice notice={message} />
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
