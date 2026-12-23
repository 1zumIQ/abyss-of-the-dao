'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { useRef, useState } from 'react';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import {
  retryWorkshopPublicationCommandSchemaV1,
  workshopPublicationRetryResponseSchemaV1,
} from '@daoyuan/publication/domain/browser-transport';
import { useWorkshopDataReload } from '@daoyuan/workshop-client/data';
import {
  sendWorkshopMutation,
  workshopDataFailureDetails,
  workshopMutationFailureDetails,
} from '@daoyuan/workshop-client/shell/client-http';
import {
  useWorkshopClientRequestId,
  useWorkshopCommand,
} from '@daoyuan/workshop-client/shell/use-workshop-command';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import {
  HighRiskConfirmDialog,
  type HighRiskConfirmationPolicy,
} from '@daoyuan/workshop-client/shell/HighRiskConfirmDialog';
import { RefreshActionButton } from '@daoyuan/ui/refresh-action-button';

import { reviewDataInvalidations } from '@daoyuan/review/ui/data/keys';
import { reviewPublicationAttemptsApiPath } from '@daoyuan/review/ui/routes';

import { presentReviewMutationFailure, RETRY_PUBLICATION } from './failure-presentation';

type PublicationAttemptOptions = Readonly<{
  disabled: boolean;
  releasePublicationId: string;
  /** The failed, non-retryable attempt a recovery acknowledges. */
  terminalAttemptId?: string;
  /** Reloads a containing view the attempt's own reload misses; rejects when it did not reload. */
  onProjectionRefresh?: () => void | Promise<unknown>;
  /** What each outcome says; `stale` takes the committed message as `value1`. */
  outcomeKeys: Readonly<Record<'failed' | 'committed' | 'stale' | 'reloaded', keyof typeof messages.en>>;
}>;

/**
 * One confirmed request for a new publication attempt: a retry that resumes, or the recovery of a
 * terminal failure. It is sent once, and disabling it closes its confirmation for good.
 */
export function usePublicationAttempt({
  disabled,
  onProjectionRefresh,
  outcomeKeys,
  releasePublicationId,
  terminalAttemptId,
}: PublicationAttemptOptions) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const reload = useWorkshopDataReload();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const requestId = useWorkshopClientRequestId();
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  const { reloadCommitted, state, submit } = useWorkshopCommand<'start'>({
    disabled,
    refreshProjections: () => Promise.all([
      reload(reviewDataInvalidations.publicationRetried(releasePublicationId)),
      ...(onProjectionRefresh ? [onProjectionRefresh()] : []),
    ]),
  });
  const pending = state.status === 'pending';

  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && confirmationOpen) setConfirmationOpen(false);
  }

  function start(): Promise<void> {
    return runPromise(Effect.gen(function* () {
      const outcome = yield* awaitPort(submit('start', () => sendWorkshopMutation({
        report: RETRY_PUBLICATION,
        pathname: reviewPublicationAttemptsApiPath(releasePublicationId),
        body: retryWorkshopPublicationCommandSchemaV1.parse({
          schemaVersion: 1,
          data: { clientRequestId: requestId.clientRequestId, terminalAttemptId },
        }),
        responseSchema: workshopPublicationRetryResponseSchemaV1,
      })));
      // An unknown outcome may have registered the attempt, so its retry
      // replays the same request ID.
      requestId.settle(outcome);
    }));
  }

  function presentMessage(): string | null {
    if (state.status === 'failed') return presentReviewMutationFailure(state.error, outcomeKeys.failed, locale);
    if (state.status !== 'committed') return null;
    switch (state.projection) {
      case 'current':
        return translateCopy(outcomeKeys.committed);
      case 'stale':
        return translateCopy(outcomeKeys.stale, { value1: translateCopy(outcomeKeys.committed) });
      case 'reloaded':
        return translateCopy(outcomeKeys.reloaded);
    }
  }

  const message = presentMessage();
  const failure = state.status === 'failed' ? workshopMutationFailureDetails(state.error, RETRY_PUBLICATION) : null;
  return {
    status: state.status,
    trigger: {
      disabled: disabled || pending || state.status === 'committed',
      onClick: () => setConfirmationOpen(true),
      ref: triggerRef,
      type: 'button' as const,
      variant: 'outline' as const,
    },
    feedback: message === null ? null : (
      <>
        <p aria-live="polite" className="c-feedback-text">{message}</p>
        {failure ? <FailureDetails {...failure} /> : null}
        {state.status === 'committed' && state.projection === 'stale' ? <>
          <RefreshActionButton
            label={translateCopy('publicationretry.reloadPublicationStatus')}
            onClick={reloadCommitted}
            pending={state.refreshing}
            pendingLabel={translateCopy('publicationretry.reloadingPublicationStatus')}
          />
          <FailureDetails {...workshopDataFailureDetails(state.refreshError)} committedAction={RETRY_PUBLICATION.operation} />
        </> : null}
      </>
    ),
    confirmation: (policy: HighRiskConfirmationPolicy) => (
      <HighRiskConfirmDialog
        busy={pending}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          triggerRef.current?.focus();
        }}
        onConfirm={() => {
          setConfirmationOpen(false);
          void start();
        }}
        onOpenChange={(open) => {
          if (!pending) setConfirmationOpen(open);
        }}
        open={!disabled && confirmationOpen}
        policy={policy}
      />
    ),
  };
}
