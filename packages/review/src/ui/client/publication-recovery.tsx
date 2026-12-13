'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';
import { useSWRConfig } from 'swr';

import {
  retryWorkshopPublicationCommandSchemaV1,
  workshopPublicationRetryResponseSchemaV1,
} from '@daoyuan/publication/domain/browser-transport';

import {
  sendWorkshopMutation,
  workshopMutationFailureDetails,
} from '@daoyuan/workshop-client/shell/client-http';
import {
  useWorkshopClientRequestId,
  useWorkshopCommand,
} from '@daoyuan/workshop-client/shell/use-workshop-command';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import {
  HighRiskConfirmDialog,
} from '@daoyuan/workshop-client/shell/HighRiskConfirmDialog';
import {
  RefreshActionButton,
} from '@daoyuan/ui/refresh-action-button';
import { publicationRecoveryConfirmationPolicy } from './high-risk-policy';
import { reviewDataInvalidations } from '@daoyuan/review/ui/data/keys';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { presentReviewMutationFailure } from './failure-presentation';

type PublicationRecoveryProps = Readonly<{
  disabled?: boolean;
  releasePublicationId: string;
  /** The failed, non-retryable attempt this recovery acknowledges. */
  terminalAttemptId: string;
  targetLabel: string;
}>;

/**
 * Restarts an approved version whose latest attempt failed for good. The new
 * attempt re-runs every check from the frozen plan; the failure stays on record.
 */
export function PublicationRecovery({
  disabled = false,
  releasePublicationId,
  terminalAttemptId,
  targetLabel,
}: PublicationRecoveryProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const { mutate } = useSWRConfig();
  const confirmationTrigger = useRef<HTMLButtonElement>(null);
  const requestId = useWorkshopClientRequestId();
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const command = useWorkshopCommand<'recover'>({
    disabled,
    refreshProjections: () => Promise.all(
      reviewDataInvalidations.publicationRetried(releasePublicationId).map((key) => mutate(key)),
    ),
  });
  const { state } = command;
  const pending = state.status === 'pending';
  const committed = state.status === 'committed';

  function recover(): Promise<void> {
    return runPromise(Effect.gen(function* () {
      const outcome = yield* awaitPort(command.submit('recover', () => sendWorkshopMutation({
        report: { subsystem: 'publication', operation: 'recover_publication' },
        pathname: `/workshop/api/review/publications/${releasePublicationId}/attempts`,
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
    if (state.status === 'failed') {
      return presentReviewMutationFailure(
        state.error, 'publicationrecovery.publicationWasNotRestartedRefreshTheStateAnd', locale,
      );
    }
    if (state.status !== 'committed') return null;
    const committedMessage = translateCopy('publicationrecovery.publicationRunsAgainFromTheApprovedVersion');
    switch (state.projection) {
      case 'current':
        return committedMessage;
      case 'stale':
        return translateCopy('publicationrecovery.theLatestStateCouldNotBeLoadedReloadOnly', { value1: committedMessage });
      case 'reloaded':
        return translateCopy('publicationrecovery.publicationRestartedLatestStateReloaded');
    }
  }

  const message = presentMessage();
  const failure = state.status === 'failed' ? workshopMutationFailureDetails(state.error, 'publication_retry') : null;
  return (
    <>
      <p className="c-feedback-text">{translateCopy('publicationrecovery.thisFailureWontClearOnItsOwn')}</p>
      <div className="c-review-actions">
        <Button
          disabled={disabled || pending || committed}
          onClick={() => setConfirmationOpen(true)}
          ref={confirmationTrigger}
          type="button"
          variant="outline"
        >
          {pending
            ? <LoadingIcon data-icon="inline-start" />
            : <RotateCcw aria-hidden="true" data-icon="inline-start" />}
          {pending
            ? translateCopy('publicationrecovery.restarting')
            : committed
              ? translateCopy('publicationrecovery.publicationRestarted')
              : translateCopy('publicationrecovery.restartPublication')}
        </Button>
        {message ? <p aria-live="polite" className="c-feedback-text">{message}</p> : null}
        {failure ? <FailureDetails {...failure} /> : null}
        {state.status === 'committed' && state.projection === 'stale' ? (
          <RefreshActionButton
            label={translateCopy('publicationretry.reloadPublicationStatus')}
            onClick={command.reloadCommitted}
            pending={state.refreshing}
            pendingLabel={translateCopy('publicationretry.reloadingPublicationStatus')}
          />
        ) : null}
      </div>
      <HighRiskConfirmDialog
        busy={pending}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          confirmationTrigger.current?.focus();
        }}
        onConfirm={() => {
          if (disabled) return;
          setConfirmationOpen(false);
          void recover();
        }}
        onOpenChange={(open) => {
          if (!pending) setConfirmationOpen(open);
        }}
        open={!disabled && confirmationOpen}
        policy={publicationRecoveryConfirmationPolicy(targetLabel, locale)}
      />
    </>
  );
}
