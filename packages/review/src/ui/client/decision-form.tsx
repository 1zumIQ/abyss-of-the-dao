'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { Button } from '@daoyuan/ui/button';
import {
  Field,
  FieldLabel,
} from '@daoyuan/ui/field';
import { Separator } from '@daoyuan/ui/separator';
import { Textarea } from '@daoyuan/ui/textarea';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { resolveRovingFocusIndex } from '@daoyuan/workshop-client/shell/roving-focus';
import { Check, X } from 'lucide-react';
import { type KeyboardEvent, useRef, useState } from 'react';
import { useSWRConfig } from 'swr';

import { reviewDecisionTransportCodec } from '@daoyuan/review/domain';

import {
  buildApproveCommand,
  buildRejectCommand,
  type FeedbackDraft,
  type ReviewLocatorOptions,
} from './commands';
import {
  presentWorkshopMutationFailure,
  refreshWorkshopProjection,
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
import {
  ReviewSection,
  type ReviewSectionVariant,
} from '@daoyuan/review/ui/display/ReviewSection';
import { useWorkshopCommand } from '@daoyuan/workshop-client/shell/use-workshop-command';
import { reviewDataInvalidations } from '@daoyuan/review/ui/data/keys';

type ReviewDecisionFormProps = Readonly<{
  children?(section: React.ReactNode): React.ReactNode;
  disabled?: boolean;
  submissionId: string;
  mutationToken: string;
  /** Token of the advisory analysis view on screen, captured when a decision is prepared. */
  analysisViewToken?: string | null;
  /** Refreshes advisory projections after a commit; its failure never marks the decision stale. */
  onDecisionCommitted?: () => Promise<unknown>;
  requestedAction?: 'approve' | 'reject';
  locatorOptions: ReviewLocatorOptions;
  targetLabel: string;
  variant?: ReviewSectionVariant;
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
  children,
  disabled = false,
  submissionId,
  mutationToken,
  analysisViewToken = null,
  onDecisionCommitted,
  requestedAction,
  locatorOptions,
  targetLabel,
  variant = 'panel',
}: ReviewDecisionFormProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const { mutate } = useSWRConfig();
  const approveTrigger = useRef<HTMLButtonElement>(null);
  const rejectTrigger = useRef<HTMLButtonElement>(null);
  const decisionTabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const confirmationAction = useRef<'approve' | 'reject'>('approve');
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [feedback, setFeedback] = useState<readonly FeedbackDraft[]>([]);
  const [preparationMessage, setPreparationMessage] = useState<string | null>(null);
  const [prepared, setPrepared] = useState<PreparedReviewDecision | null>(null);
  const [previousRequestedAction, setPreviousRequestedAction] = useState(requestedAction);
  const [activeDecision, setActiveDecision] = useState<'approve' | 'reject'>(requestedAction ?? 'approve');
  const command = useWorkshopCommand<'approve' | 'reject'>({
    disabled,
    refreshProjections: () => Promise.all([
      ...reviewDataInvalidations.decisionChanged(submissionId)
        .map((key) => mutate(key)),
      // Analysis is advisory: its refresh failing leaves the decision projection current.
      refreshWorkshopProjection(onDecisionCommitted),
    ]),
  });
  const { state } = command;
  const decisionTabs = [
    { id: 'approve', label: translateCopy("reviewdecisionform.approveAndPublish") },
    { id: 'reject', label: translateCopy("reviewdecisionform.rejectAndRequestRevisions") },
  ] as const;

  if (requestedAction !== previousRequestedAction) {
    setPreviousRequestedAction(requestedAction);
    if (requestedAction) setActiveDecision(requestedAction);
  }

  function handleDecisionTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ): void {
    const nextIndex = resolveRovingFocusIndex(
      event.key,
      currentIndex,
      decisionTabs.length,
      'horizontal',
    );
    if (nextIndex === null) return;
    const nextTab = decisionTabs[nextIndex];
    if (!nextTab) return;
    event.preventDefault();
    setActiveDecision(nextTab.id);
    decisionTabRefs.current[nextIndex]?.focus({ preventScroll: true });
  }

  if (disabled && prepared !== null) setPrepared(null);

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
          analysisViewToken,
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
          analysisViewToken,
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

  const section = (
    <ReviewSection
      anchorId="review-section-decision"
      title={translateCopy("reviewdecisionform.reviewDecision")}
      variant={variant}
    >
        <div className="c-review-decision-grid">
          <div
            aria-label={translateCopy("reviewdecisionform.reviewDecision")}
            aria-orientation="horizontal"
            className="c-segmented c-review-decision-tabs"
            role="tablist"
          >
            {decisionTabs.map((tab, index) => (
              <button
                aria-controls={`review-decision-panel-${tab.id}`}
                aria-selected={activeDecision === tab.id}
                className="c-segmented__item"
                id={`review-decision-tab-${tab.id}`}
                key={tab.id}
                onClick={() => setActiveDecision(tab.id)}
                onKeyDown={(event) => handleDecisionTabKeyDown(event, index)}
                ref={(node) => {
                  decisionTabRefs.current[index] = node;
                }}
                role="tab"
                tabIndex={activeDecision === tab.id ? 0 : -1}
                type="button"
              >
                {tab.label}
              </button>
            ))}
          </div>

          <form
            aria-labelledby="review-decision-tab-approve"
            className="c-review-decision-panel"
            hidden={activeDecision !== 'approve'}
            id="review-decision-panel-approve"
            onSubmit={prepareApprove}
            role="tabpanel"
            tabIndex={0}
          >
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
            aria-labelledby="review-decision-tab-reject"
            className="c-review-decision-panel"
            hidden={activeDecision !== 'reject'}
            id="review-decision-panel-reject"
            onSubmit={prepareReject}
            role="tabpanel"
            tabIndex={0}
          >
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
          if (!open && !pending) setPrepared(null);
        }}
        open={!disabled && prepared !== null}
        policy={reviewDecisionConfirmationPolicy(
          prepared?.action ?? 'approve',
          targetLabel, locale,
        )}
      />
    </ReviewSection>
  );

  return children ? children(section) : section;
}
