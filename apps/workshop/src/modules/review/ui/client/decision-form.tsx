'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/client/messages';


import { WorkshopFailureDetails } from '@/modules/shell/ui/WorkshopFailureDetails';
import { Button } from '@daoyuan/ui/button';
import {
  Field,
  FieldDescription,
  FieldLabel,
} from '@daoyuan/ui/field';
import { Separator } from '@daoyuan/ui/separator';
import { Textarea } from '@daoyuan/ui/textarea';
import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import { Check, MessageSquarePlus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useSWRConfig } from 'swr';

import {
  MAX_REVIEW_FEEDBACK_ITEMS,
  reviewDecisionTransportCodec,
} from '@/modules/review/domain';
import { workshopDataInvalidations } from '@/modules/client-data';

import {
  buildApproveCommand,
  buildRejectCommand,
  createEmptyFeedbackDraft,
  type FeedbackDraft,
  type ReviewLocatorOptions,
} from './commands';
import {
  presentWorkshopMutationFailure,
  sendWorkshopMutation,
  WorkshopMutationError,
} from '@/modules/shell/ui/client-http';
import {
  HighRiskConfirmDialog,
} from '@/modules/shell/ui/HighRiskConfirmDialog';
import {
  RefreshActionButton,
} from '@/modules/shell/ui/RefreshActionButton';
import {
  executeReviewCommand,
  refreshReviewProjection,
} from './command-outcome';
import { FeedbackLocatorEditor } from './feedback-locator-editor';
import { reviewDecisionConfirmationPolicy } from './high-risk-policy';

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
  return presentWorkshopMutationFailure(error, translate(messages, locale, "presentreviewdecisionfailure.theReviewDecisionDidNotCompleteReloadAndRetry"));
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
  const feedbackCounter = useRef(0);
  const submissionPending = useRef(false);
  const approveTrigger = useRef<HTMLButtonElement>(null);
  const rejectTrigger = useRef<HTMLButtonElement>(null);
  const addFeedbackTrigger = useRef<HTMLButtonElement>(null);
  const feedbackRemoveTriggers = useRef(new Map<string, HTMLButtonElement>());
  const pendingFeedbackFocus = useRef<string | 'add' | null>(null);
  const confirmationAction = useRef<'approve' | 'reject'>('approve');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<readonly FeedbackDraft[]>([]);
  const [pendingAction, setPendingAction] = useState<'approve' | 'reject' | null>(null);
  const [committedAction, setCommittedAction] = useState<
    'approve' | 'reject' | null
  >(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [failure, setFailure] = useState<WorkshopMutationError | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedReviewDecision | null>(null);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);

  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && prepared !== null) setPrepared(null);
  }

  useEffect(() => {
    const pending = pendingFeedbackFocus.current;
    if (pending === null) return;
    pendingFeedbackFocus.current = null;
    const target = pending === 'add'
      ? addFeedbackTrigger.current
      : feedbackRemoveTriggers.current.get(pending);
    target?.focus({ preventScroll: true });
  }, [feedback]);

  function addFeedback(): void {
    if (feedback.length >= MAX_REVIEW_FEEDBACK_ITEMS) return;
    feedbackCounter.current += 1;
    const draft = createEmptyFeedbackDraft(String(feedbackCounter.current));
    setFeedback((current) => [...current, draft]);
  }

  function updateFeedback(next: FeedbackDraft): void {
    setFeedback((current) => current.map((item) => (
      item.key === next.key ? next : item
    )));
  }

  function removeFeedback(key: string): void {
    const removedIndex = feedback.findIndex((item) => item.key === key);
    if (removedIndex < 0) return;
    const focusTarget = feedback[removedIndex + 1] ?? feedback[removedIndex - 1];
    pendingFeedbackFocus.current = focusTarget?.key ?? 'add';
    setFeedback((current) => current.filter((item) => item.key !== key));
  }

  async function submitDecision(
    action: 'approve' | 'reject',
    command: unknown,
  ): Promise<void> {
    if (disabled || submissionPending.current || committedAction !== null) return;
    submissionPending.current = true;
    setPendingAction(action);
    setMessage(null);
    setFailure(null);
    setRefreshFailed(false);
    const outcome = await executeReviewCommand(() => sendWorkshopMutation({
        pathname: `/workshop/api/review/submissions/${submissionId}/decisions`,
        body: command,
        responseSchema: reviewDecisionTransportCodec.decodedSchema,
      }));
    setPendingAction(null);

    if (outcome.status === 'failed') {
      submissionPending.current = false;
      setFailure(outcome.error instanceof WorkshopMutationError ? outcome.error : null);
      setMessage(presentReviewDecisionFailure(outcome.error, locale));
      return;
    }

    const committedMessage = action === 'approve'
      ? translateCopy("reviewdecisionform.approvalSavedPublicationStartsAutomatically")
      : translateCopy("reviewdecisionform.rejectionAndPreciseFeedbackSaved");
    setCommittedAction(action);
    setMessage(committedMessage);
    setRefreshing(true);
    const refresh = await refreshReviewProjection(() => Promise.all(
      workshopDataInvalidations.reviewDecisionChanged(submissionId)
        .map((key) => mutate(key)),
    ));
    setRefreshing(false);
    submissionPending.current = false;
    if (refresh.status === 'failed') {
      setRefreshFailed(true);
      setMessage(
        translateCopy("reviewdecisionform.theLatestStateCouldNotBeLoadedReloadOnly", { value1: String(committedMessage) }),
      );
    }
  }

  async function refreshCommittedDecision(): Promise<void> {
    if (refreshing || committedAction === null) return;
    setRefreshing(true);
    const refresh = await refreshReviewProjection(() => Promise.all(
      workshopDataInvalidations.reviewDecisionChanged(submissionId)
        .map((key) => mutate(key)),
    ));
    setRefreshing(false);
    if (refresh.status === 'failed') {
      setRefreshFailed(true);
      return;
    }
    setRefreshFailed(false);
    setMessage(translateCopy("reviewdecisionform.reviewDecisionSavedLatestStateReloaded"));
  }

  function prepareApprove(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (disabled) return;
    try {
      confirmationAction.current = 'approve';
      setMessage(null);
      setFailure(null);
      setPrepared({
        action: 'approve',
        command: buildApproveCommand({
          mutationToken,
          note,
        }),
      });
    } catch {
      setMessage(translateCopy("reviewdecisionform.approvalNotesDoNotMeetRequirementsCheckThemAnd"));
    }
  }

  function prepareReject(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (disabled) return;
    try {
      confirmationAction.current = 'reject';
      setMessage(null);
      setFailure(null);
      setPrepared({
        action: 'reject',
        command: buildRejectCommand({
          mutationToken,
          reason,
          feedback,
        }),
      });
    } catch (error) {
      setMessage(
        error instanceof TypeError
          ? error.message
          : translateCopy("reviewdecisionform.enterARejectionReasonAndCheckEachFeedbackTarget"),
      );
    }
  }

  const pending = pendingAction !== null;
  const commandDisabled = disabled || pending || committedAction !== null;

  return (
    <section
      aria-labelledby="review-decision-title"
      className="c-panel c-review-section"
      id="review-section-decision"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-decision-title">{translateCopy("reviewdecisionform.reviewDecision")}</h2>
        <p className="c-panel__meta">
          {translateCopy("reviewdecisionform.submissionRechecksRolesModAuthorEligibilitySubmittedRevisionAnd")}</p>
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
              <FieldDescription>
                {translateCopy("reviewdecisionform.approvalSavesTheDecisionBeforeStartingPublicationAutomatically")}</FieldDescription>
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

            <div className="c-review-form">
              <div className="c-review-feedback-group__head">
                <div>
                  <h4 className="c-review-feedback-group__title">{translateCopy("reviewdecisionform.preciseFeedbackOptional")}</h4>
                  <p className="c-review-message">
                    {translateCopy("reviewdecisionform.locationFeedbackIsSentToTheAuthorWithThe")}</p>
                </div>
                <Button
                  aria-label={translateCopy("reviewdecisionform.addLocationIssue")}
                  disabled={
                    commandDisabled
                    || feedback.length >= MAX_REVIEW_FEEDBACK_ITEMS
                  }
                  onClick={addFeedback}
                  ref={addFeedbackTrigger}
                  type="button"
                  variant="outline"
                >
                  <MessageSquarePlus aria-hidden="true" data-icon="inline-start" />
                  {translateCopy("reviewdecisionform.addIssue")}</Button>
              </div>
              {feedback.length > 0 ? (
                <ul className="c-review-feedback-list">
                  {feedback.map((item, index) => (
                    <FeedbackLocatorEditor
                      feedback={item}
                      key={item.key}
                      onChange={updateFeedback}
                      onRemove={() => removeFeedback(item.key)}
                      options={locatorOptions}
                      removeButtonLabel={translateCopy("reviewdecisionform.removeLocationIssue", { value1: String(index + 1) })}
                      removeButtonRef={(node) => {
                        if (node) feedbackRemoveTriggers.current.set(item.key, node);
                        else feedbackRemoveTriggers.current.delete(item.key);
                      }}
                    />
                  ))}
                </ul>
              ) : (
                <p className="c-review-message">
                  {translateCopy("reviewdecisionform.noPreciseLocationAddedAnOverallRejectionReasonIs")}</p>
              )}
            </div>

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
          <p aria-live="polite" className="c-review-message">{message}</p>
        ) : null}
        {failure ? (
          <WorkshopFailureDetails failureId={failure.failureId} code={failure.code} operation="review_decision" />
        ) : null}
        {committedAction !== null && refreshFailed ? (
          <div className="c-review-actions">
            <RefreshActionButton
              label={translateCopy("reviewdecisionform.reloadSavedDecision")}
              onClick={refreshCommittedDecision}
              pending={refreshing}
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
          void submitDecision(decision.action, decision.command);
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
