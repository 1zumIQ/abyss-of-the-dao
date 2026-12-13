'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';
import { useWorkshopDataReload } from '@daoyuan/workshop-client/data';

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
import { publicationRetryConfirmationPolicy } from './high-risk-policy';
import { reviewDataInvalidations } from '@daoyuan/review/ui/data/keys';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { presentReviewMutationFailure } from './failure-presentation';

type PublicationRetryProps = Readonly<{
  disabled?: boolean;
  /** Reloads a containing view the retry's own reload misses; rejects when it did not reload. */
  onProjectionRefresh?: () => void | Promise<unknown>;
  releasePublicationId: string;
  targetLabel: string;
  /**
   * `row` is a desk row's inline action: a small "Retry" named by its target, beside the row's
   * other actions, with the outcome on its own line under them.
   */
  variant?: 'default' | 'row';
}>;

export function PublicationRetry({
  disabled = false,
  onProjectionRefresh,
  releasePublicationId,
  targetLabel,
  variant = 'default',
}: PublicationRetryProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const reload = useWorkshopDataReload();
  const confirmationTrigger = useRef<HTMLButtonElement>(null);
  const requestId = useWorkshopClientRequestId();
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  const command = useWorkshopCommand<'retry'>({
    disabled,
    refreshProjections: () => Promise.all([
      reload(reviewDataInvalidations.publicationRetried(releasePublicationId)),
      ...(onProjectionRefresh ? [onProjectionRefresh()] : []),
    ]),
  });
  const { state } = command;
  const pending = state.status === 'pending';
  const committed = state.status === 'committed';

  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && confirmationOpen) setConfirmationOpen(false);
  }

  function retry(): Promise<void> {
    return runPromise(Effect.gen(function* () {
      const outcome = yield* awaitPort(command.submit('retry', () => sendWorkshopMutation({
        report: { subsystem: 'publication', operation: 'retry_publication' },
        pathname: `/workshop/api/review/publications/${releasePublicationId}/attempts`,
        body: retryWorkshopPublicationCommandSchemaV1.parse({
          schemaVersion: 1,
          data: { clientRequestId: requestId.clientRequestId },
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
        state.error, 'publicationretry.publicationRetryWasNotRegisteredRefreshTheStateAnd', locale,
      );
    }
    if (state.status !== 'committed') return null;
    const committedMessage = translateCopy("publicationretry.retryRegisteredPublicationContinuesFromCurrentProgress");
    switch (state.projection) {
      case 'current':
        return committedMessage;
      case 'stale':
        return translateCopy("publicationretry.theLatestStateCouldNotBeLoadedReloadOnly", { value1: String(committedMessage) });
      case 'reloaded':
        return translateCopy("publicationretry.publicationRetryRegisteredLatestStateReloaded");
    }
  }

  const message = presentMessage();
  const failure = state.status === 'failed' ? workshopMutationFailureDetails(state.error, 'publication_retry') : null;
  const row = variant === 'row';
  const button = (
    <Button
      aria-label={row ? translateCopy('publicationretry.retryPublicationOf', { value1: targetLabel }) : undefined}
      disabled={disabled || pending || committed}
      onClick={() => setConfirmationOpen(true)}
      ref={confirmationTrigger}
      size={row ? 'sm' : 'default'}
      type="button"
      variant="outline"
    >
      {pending ? (
        <LoadingIcon data-icon="inline-start" />
      ) : row ? null : (
        <RotateCcw aria-hidden="true" data-icon="inline-start" />
      )}
      {pending
        ? translateCopy("publicationretry.registeringRetry")
        : committed
          ? translateCopy("publicationretry.publicationRetryRegistered")
          : row ? translateCopy('publicationretry.retry') : translateCopy("publicationretry.retryPublication")}
    </Button>
  );
  const feedback = (
    <>
      {message ? <p aria-live="polite" className="c-feedback-text">{message}</p> : null}
      {failure ? <FailureDetails {...failure} /> : null}
      {state.status === 'committed' && state.projection === 'stale' ? (
        <RefreshActionButton
          label={translateCopy("publicationretry.reloadPublicationStatus")}
          onClick={command.reloadCommitted}
          pending={state.refreshing}
          pendingLabel={translateCopy("publicationretry.reloadingPublicationStatus")}
        />
      ) : null}
    </>
  );

  return (
    <>
      {row ? (
        <>
          {button}
          {message || failure || state.status === 'committed'
            ? <div className="c-review-desk__retry-feedback">{feedback}</div>
            : null}
        </>
      ) : (
        <div className="c-review-actions">
          {button}
          {feedback}
        </div>
      )}
      <HighRiskConfirmDialog
        busy={pending}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          confirmationTrigger.current?.focus();
        }}
        onConfirm={() => {
          if (disabled) return;
          setConfirmationOpen(false);
          void retry();
        }}
        onOpenChange={(open) => {
          if (disabled) {
            setConfirmationOpen(false);
            return;
          }
          if (!pending) setConfirmationOpen(open);
        }}
        open={!disabled && confirmationOpen}
        policy={publicationRetryConfirmationPolicy(targetLabel, locale)}
      />
    </>
  );
}
