'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/client/messages';


import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';
import { useSWRConfig } from 'swr';
import { v7 as uuidV7 } from 'uuid';

import {
  retryWorkshopPublicationCommandSchemaV1,
  workshopPublicationRetryResponseSchemaV1,
} from '@daoyuan/publication/domain/browser-transport';

import {
  presentWorkshopMutationFailure,
  sendWorkshopMutation,
  workshopMutationFailureDetails,
  WorkshopMutationError,
} from '@daoyuan/workshop-client/shell/client-http';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import {
  HighRiskConfirmDialog,
} from '@daoyuan/workshop-client/shell/HighRiskConfirmDialog';
import {
  RefreshActionButton,
} from '@daoyuan/ui/refresh-action-button';
import { publicationRetryConfirmationPolicy } from './high-risk-policy';
import { useReviewCommand } from './use-review-command';
import { reviewDataInvalidations } from '@/modules/review/ui/data/keys';

type PublicationRetryProps = Readonly<{
  disabled?: boolean;
  onProjectionRefresh?: () => void | Promise<unknown>;
  releasePublicationId: string;
  targetLabel: string;
}>;

export function PublicationRetry({
  disabled = false,
  onProjectionRefresh,
  releasePublicationId,
  targetLabel,
}: PublicationRetryProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const { mutate } = useSWRConfig();
  const confirmationTrigger = useRef<HTMLButtonElement>(null);
  const [clientRequestId, setClientRequestId] = useState(() => uuidV7());
  const [confirmationOpen, setConfirmationOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  const command = useReviewCommand<'retry'>({
    disabled,
    refreshProjections: () => Promise.all([
      ...reviewDataInvalidations.publicationRetried(releasePublicationId)
        .map((key) => mutate(key)),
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

  async function retry(): Promise<void> {
    const outcome = await command.submit('retry', () => sendWorkshopMutation({
      pathname: `/workshop/api/review/publications/${releasePublicationId}/attempts`,
      body: retryWorkshopPublicationCommandSchemaV1.parse({
        schemaVersion: 1,
        data: { clientRequestId },
      }),
      responseSchema: workshopPublicationRetryResponseSchemaV1,
    }));
    // An unknown outcome may have registered the attempt, so its retry must
    // replay the same request ID; a definitive failure starts a new request.
    if (
      outcome.status === 'failed'
      && !(outcome.error instanceof WorkshopMutationError && outcome.error.outcomeUnknown)
    ) {
      setClientRequestId(uuidV7());
    }
  }

  function presentMessage(): string | null {
    if (state.status === 'failed') {
      return state.error instanceof WorkshopMutationError
        && state.error.status === 409
        && state.error.code === 'PUBLICATION_NOT_RETRYABLE'
        ? translateCopy("publicationretry.theCurrentStatusDoesNotAllowRetries")
        : presentWorkshopMutationFailure(
            state.error,
            translateCopy("publicationretry.publicationRetryWasNotRegisteredRefreshTheStateAnd"),
            locale,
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

  return (
    <>
      <div className="c-review-actions">
        <Button
          disabled={disabled || pending || committed}
          onClick={() => setConfirmationOpen(true)}
          ref={confirmationTrigger}
          type="button"
          variant="outline"
        >
          {pending ? (
            <LoadingIcon data-icon="inline-start" />
          ) : (
            <RotateCcw aria-hidden="true" data-icon="inline-start" />
          )}
          {pending ? translateCopy("publicationretry.registeringRetry") : committed ? translateCopy("publicationretry.publicationRetryRegistered") : translateCopy("publicationretry.retryPublication")}
        </Button>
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
