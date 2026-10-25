'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/client/messages';


import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { Button } from '@daoyuan/ui/button';
import {
  Field,
  FieldLabel,
} from '@daoyuan/ui/field';
import { Separator } from '@daoyuan/ui/separator';
import { Textarea } from '@daoyuan/ui/textarea';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { Check, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useSWRConfig } from 'swr';

import { reviewDecisionTransportCodec } from '@/modules/review/domain';

import {
  buildApproveCommand,
  buildRejectCommand,
  type FeedbackDraft,
  type ReviewLocatorOptions,
} from './commands';
import {
  presentWorkshopMutationFailure,
  sendWorkshopMutation,
  workshopMutationFailureDetails,
  WorkshopMutationError,
} from '@daoyuan/workshop-client/shell/client-http';
import {
  HighRiskConfirmDialog,
} from '@daoyuan/workshop-client/shell/HighRiskConfirmDialog';
import {
  RefreshActionButton,
} from '@daoyuan/ui/refresh-action-button';
import { reviewDecisionConfirmationPolicy } from './high-risk-policy';
import { ReviewFeedbackList } from './review-feedback-list';
import { useReviewCommand } from './use-review-command';
import { reviewDataInvalidations } from '@/modules/review/ui/data/keys';

type ReviewDecisionFormProps = Readonly<{
  disabled?: boolean;
  submissionId: string;
  mutationToken: string;
  locatorOptions: ReviewLocatorOptions;
  targetLabel: string;
}>;

type PreparedReviewDecision = Readonly<{
  action: 'approve' | 'reject';
  command: unknown;
}>;

function presentReviewDecisionFailure(error: unknown, locale: Locale = DEFAULT_LOCALE): string {
  if (error instanceof WorkshopMutationError && !error.outcomeUnknown) {
    switch (error.code) {
      case 'REVIEW_OWNER_INELIGIBLE':
        return translate(messages, locale, "presentreviewdecisionfailure.theModAuthorIsNotEligibleToPublishSo");
      case 'REVIEW_DEPENDENCY_INVALID':
        return translate(messages, locale, "presentreviewdecisionfailure.currentPublicationChecksFailedSoApprovalDidNotComplete");
      case 'REVIEW_FEEDBACK_LOCATOR_INVALID':
        return translate(messages, locale, "presentreviewdecisionfailure.theFeedbackTargetOrLocationIsInvalidSoThe");
    }
  }
  return presentWorkshopMutationFailure(error, translate(messages, locale, "presentreviewdecisionfailure.theReviewDecisionDidNotCompleteReloadAndRetry"), locale);
}

export function ReviewDecisionForm({
  disabled = false,
  submissionId,
  mutationToken,
  locatorOptions,
  targetLabel,
}: ReviewDecisionFormProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const { mutate } = useSWRConfig();
  const approveTrigger = useRef<HTMLButtonElement>(null);
  const rejectTrigger = useRef<HTMLButtonElement>(null);
  const confirmationAction = useRef<'approve' | 'reject'>('approve');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<readonly FeedbackDraft[]>([]);
  const [preparationMessage, setPreparationMessage] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedReviewDecision | null>(null);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  const command = useReviewCommand<'approve' | 'reject'>({
    disabled,
    refreshProjections: () => Promise.all(
      reviewDataInvalidations.decisionChanged(submissionId)
        .map((key) => mutate(key)),
    ),
  });
  const { state } = command;

  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && prepared !== null) setPrepared(null);
  }

  function submitDecision(decision: PreparedReviewDecision): void {
    setPreparationMessage(null);
    void command.submit(decision.action, () => sendWorkshopMutation({
      pathname: `/workshop/api/review/submissions/${submissionId}/decisions`,
      body: decision.command,
      responseSchema: reviewDecisionTransportCodec.decodedSchema,
    }));
  }

  function presentCommandMessage(): string | null {
    if (state.status === 'failed') return presentReviewDecisionFailure(state.error, locale);
    if (state.status !== 'committed') return null;
    const committedMessage = state.action === 'approve'
      ? translateCopy("reviewdecisionform.approvalSavedPublicationStartsAutomatically")
      : translateCopy("reviewdecisionform.rejectionAndPreciseFeedbackSaved");
    switch (state.projection) {
      case 'current':
        return committedMessage;
      case 'stale':
        return translateCopy("reviewdecisionform.theLatestStateCouldNotBeLoadedReloadOnly", { value1: String(committedMessage) });
      case 'reloaded':
        return translateCopy("reviewdecisionform.reviewDecisionSavedLatestStateReloaded");
    }
  }

  function startPreparation(action: 'approve' | 'reject'): void {
    confirmationAction.current = action;
    setPreparationMessage(null);
    command.dismissFailure();
  }

  function prepareApprove(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (disabled) return;
    try {
      startPreparation('approve');
      setPrepared({
        action: 'approve',
        command: buildApproveCommand({
          mutationToken,
          note,
        }),
      });
    } catch {
      setPreparationMessage(translateCopy("reviewdecisionform.approvalNotesDoNotMeetRequirementsCheckThemAnd"));
    }
  }

  function prepareReject(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (disabled) return;
    try {
      startPreparation('reject');
      setPrepared({
        action: 'reject',
        command: buildRejectCommand({
          mutationToken,
          reason,
          feedback,
        }),
      });
    } catch (error) {
      setPreparationMessage(
        error instanceof TypeError
          ? error.message
          : translateCopy("reviewdecisionform.enterARejectionReasonAndCheckEachFeedbackTarget"),
      );
    }
  }

  const pendingAction = state.status === 'pending' ? state.action : null;
  const committedAction = state.status === 'committed' ? state.action : null;
  const pending = pendingAction !== null;
  const commandDisabled = disabled || pending || committedAction !== null;
  const message = preparationMessage ?? presentCommandMessage();
  const failure = state.status === 'failed' && state.error instanceof WorkshopMutationError
    ? state.error
    : null;

  return (
    <section
      aria-labelledby="review-decision-title"
      className="c-panel c-review-section"
      id="review-section-decision"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-decision-title">{translateCopy("reviewdecisionform.reviewDecision")}</h2>
      </div>

      <div className="c-panel__body c-review-section__body">
        <div className="c-review-decision-grid">
          <form
            className="c-review-decision-panel"
            onSubmit={prepareApprove}
          >
            <h3 className="c-review-decision-panel__title">{translateCopy("reviewdecisionform.approveAndPublish")}</h3>
            <Field>
              <FieldLabel htmlFor="review-approval-note">{translateCopy("reviewdecisionform.reviewNotesOptional")}</FieldLabel>
              <Textarea
                disabled={disabled || committedAction !== null}
                id="review-approval-note"
                maxLength={2_000}
                onChange={(event) => setNote(event.currentTarget.value)}
                value={note}
              />
            </Field>
            <div className="c-review-actions">
              <Button
                disabled={commandDisabled}
                ref={approveTrigger}
                type="submit"
              >
                {pendingAction === 'approve' ? (
                  <LoadingIcon data-icon="inline-start" />
                ) : (
                  <Check aria-hidden="true" data-icon="inline-start" />
                )}
                {pendingAction === 'approve'
                  ? translateCopy("reviewdecisionform.approving")
                  : committedAction === 'approve'
                    ? translateCopy("reviewdecisionform.approvalDecisionSaved")
                    : translateCopy("reviewdecisionform.approveAndPublish")}
              </Button>
            </div>
          </form>

          <form
            className="c-review-decision-panel"
            onSubmit={prepareReject}
          >
            <h3 className="c-review-decision-panel__title">{translateCopy("reviewdecisionform.rejectAndRequestRevisions")}</h3>
            <Field>
              <FieldLabel htmlFor="review-rejection-reason">{translateCopy("reviewdecisionform.overallRejectionReason")}</FieldLabel>
              <Textarea
                disabled={disabled || committedAction !== null}
                id="review-rejection-reason"
                maxLength={4_000}
                onChange={(event) => setReason(event.currentTarget.value)}
                required
                value={reason}
              />
            </Field>

            <Separator />

            <ReviewFeedbackList
              disabled={commandDisabled}
              feedback={feedback}
              onChange={setFeedback}
              options={locatorOptions}
            />

            <div className="c-review-actions">
              <Button
                disabled={commandDisabled}
                ref={rejectTrigger}
                type="submit"
                variant="destructive"
              >
                {pendingAction === 'reject' ? (
                  <LoadingIcon data-icon="inline-start" />
                ) : (
                  <X aria-hidden="true" data-icon="inline-start" />
                )}
                {pendingAction === 'reject'
                  ? translateCopy("reviewdecisionform.rejecting")
                  : committedAction === 'reject'
                    ? translateCopy("reviewdecisionform.rejectionDecisionSaved")
                    : translateCopy("reviewdecisionform.confirmRejection")}
              </Button>
            </div>
          </form>
        </div>

        {message ? (
          <p aria-live="polite" className="c-feedback-text">{message}</p>
        ) : null}
        {failure ? (
          <FailureDetails {...workshopMutationFailureDetails(failure, 'review_decision')} />
        ) : null}
        {state.status === 'committed' && state.projection === 'stale' ? (
          <div className="c-review-actions">
            <RefreshActionButton
              label={translateCopy("reviewdecisionform.reloadSavedDecision")}
              onClick={command.reloadCommitted}
              pending={state.refreshing}
              pendingLabel={translateCopy("reviewdecisionform.reloadingSavedDecision")}
            />
          </div>
        ) : null}
      </div>
      <HighRiskConfirmDialog
        busy={pending}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const trigger = confirmationAction.current === 'reject'
            ? rejectTrigger.current
            : approveTrigger.current;
          trigger?.focus();
        }}
        onConfirm={() => {
          if (disabled || !prepared) return;
          const decision = prepared;
          setPrepared(null);
          submitDecision(decision);
        }}
        onOpenChange={(open) => {
          if (disabled) {
            setPrepared(null);
            return;
          }
          if (!open && !pending) setPrepared(null);
        }}
        open={!disabled && prepared !== null}
        policy={reviewDecisionConfirmationPolicy(
          prepared?.action ?? 'approve',
          targetLabel, locale,
        )}
      />
    </section>
  );
}
