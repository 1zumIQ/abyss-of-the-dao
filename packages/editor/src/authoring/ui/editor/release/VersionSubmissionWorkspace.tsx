'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { FeedbackStatus } from '@daoyuan/ui/feedback';

import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import {
  presentAuthoringFailureNotice,
  presentAuthoringValidationFailure,
  presentWorkshopAuthoringFailure,
  workshopAuthoringFailureDetails,
  type AuthoringFailureNotice,
  settleAuthoringFailures,
} from '../../failures';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import { Badge } from '@daoyuan/ui/badge';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { Button } from '@daoyuan/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@daoyuan/ui/tooltip';
import { usePageRouter } from '@daoyuan/ui/page-link';
import { Fragment, useLayoutEffect, useMemo, useState } from 'react';
import { useSWRConfig } from 'swr';

import type {
  WorkshopAuthoringEditorReadModelV1,
} from '@daoyuan/editor/authoring/domain';
import { WORKSHOP_DYMOD_LIMITS } from '@daoyuan/domain/dymod/contracts';
import { dymodArchiveFileCount } from '@daoyuan/domain/dymod/payload-limits';
import {
  NavigationLink,
} from '@daoyuan/workshop-client/shell/NavigationLink';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { SectionHead } from '@daoyuan/ui/section-head';

import {
  createNextVersionDraft,
  deleteUnpublishedPackage,
} from '../../api/packages';
import {
  startValidation,
  submitDraft,
} from '../../api/release';
import { useOpenCreatedDraft } from '../../open-created-draft';
import { authoringDashboardPath, validationLocatorPath } from '../../routes';
import {
  useDraftCoordinatorSelector,
  useDraftEditorLifecycle,
  useDraftSection,
  type DraftSectionRead,
  type DraftStructuralMutationResult,
} from '../../state';
import { useDraftWebMcpStructuralAnchor } from '../../webmcp/DraftWebMcpProvider';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import { useAuthoringValidation } from '../AuthoringIssues';
import {
  draftProjectionRevision,
} from '../data/projection-state';
import {
  useDraftDiffProjection,
} from '../data/release-data';
import { stageStepStates, type StageStepState } from '../../stage-progress';
import {
  isAuthoringValidationCurrent,
  isAuthoringValidationRunActive,
  isAuthoringValidationStale,
  type AuthoringValidationView,
} from '../authoring-validation-state';
import { locatorLinkLabel } from '../issue-presentation';
import { authoringDataInvalidations } from '../../data-keys';
import { presentPublicationFailure } from '@daoyuan/publication/domain/failure-presentation';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { ReleaseChanges } from './ReleaseChanges';

type FailureMessage = AuthoringFailureNotice<keyof typeof messages.en>;

type ReleaseWorkflowValue = Pick<
  WorkshopAuthoringEditorReadModelV1,
  'stage' | 'validation' | 'submission' | 'rejection' | 'publication'
> & Readonly<{ frozen: boolean }>;

function releaseWorkflowValue(editor: WorkshopAuthoringEditorReadModelV1): ReleaseWorkflowValue {
  return {
    stage: editor.stage,
    frozen: editor.draft.frozen,
    validation: editor.validation,
    submission: editor.submission,
    rejection: editor.rejection,
    publication: editor.publication,
  };
}

/**
 * Validate changes nothing but the Draft's current validation. At an unchanged
 * revision the server answers every Validate with the one current draft-gate
 * run for that revision and ruleset, created or reused, so a read whose only
 * release change is such a run carries this command's committed outcome. Any
 * other change leaves the outcome unconfirmed.
 */
function committedValidationOutcome(
  read: DraftSectionRead<ReleaseWorkflowValue>,
  before: DraftSectionRead<ReleaseWorkflowValue>,
): DraftStructuralMutationResult | null {
  const run = read.value.validation;
  const otherReleaseStateUnchanged = canonicalJsonEquals(
    { ...read.value, validation: null },
    { ...before.value, validation: null },
  );
  return read.revision === before.revision
    && otherReleaseStateUnchanged
    && run?.purpose === 'draft_gate'
    && run.revision === before.revision
    && run.matchesDraftRevision
    && !run.isStale
    ? { revision: read.revision }
    : null;
}

type ValidationBadgeVariant = 'outline' | 'secondary' | 'success' | 'warning' | 'destructive';

/** The validation block of the Publication card: badge, its variant and the one-line guidance below it. */
export interface ReleaseValidationView {
  readonly label: string;
  readonly variant: ValidationBadgeVariant;
  readonly text: string;
  /** A current report that failed the gate; its findings are in the Issues drawer. */
  readonly failed: boolean;
}

export function releaseValidationView(
  validation: AuthoringValidationView | null,
  unavailable: boolean,
  currentRevision: number,
  locale: Locale = DEFAULT_LOCALE,
): ReleaseValidationView {
  const t = (key: keyof typeof messages.en, value1?: string) => translate(
    messages,
    locale,
    key,
    value1 === undefined ? undefined : { value1 },
  );
  const view = (label: string, variant: ValidationBadgeVariant, text: string, failed = false) => ({
    label, variant, text, failed,
  });
  if (unavailable) {
    return view(t('validationstatus.unavailable'), 'warning', t('releasevalidation.resultsUnavailable'));
  }
  if (!validation) {
    return view(t('validationstatus.notValidated'), 'outline', t('releasevalidation.validateThenSubmit'));
  }
  if (validation.status === 'queued') {
    return view(t('validationstatus.queued'), 'outline', t('releasevalidation.checksTheWholeDraft'));
  }
  if (validation.status === 'running') {
    return view(t('validationstatus.running'), 'outline', t('releasevalidation.checksTheWholeDraft'));
  }
  if (validation.status === 'failed') {
    return view(
      t('validationstatus.validationInterrupted'),
      'warning',
      presentAuthoringValidationFailure(validation.failure.code, locale),
    );
  }
  if (validation.purpose === 'submission_evidence') {
    return validation.summary.gate === 'passed'
      ? view(t('validationstatus.submitted'), 'secondary', t('releasevalidation.lockedDuringReview'))
      : view(t('validationstatus.failedValidationAtSubmission'), 'destructive', t('releasevalidation.didNotPassAtSubmission'));
  }
  if (isAuthoringValidationStale(validation, currentRevision)) {
    return view(t('validationstatus.reportExpired'), 'warning', t('releasevalidation.contentChanged'));
  }
  if (validation.summary.gate !== 'passed') {
    const errors = validation.summary.errorCount;
    return view(
      t('validationstatus.validationFailed'),
      'destructive',
      errors === 1 ? t('releasevalidation.oneError') : t('releasevalidation.errors', String(errors)),
      true,
    );
  }
  return validation.canSubmit
    ? view(t('validationstatus.validationPassed'), 'success', t('releasevalidation.readyToSubmit'))
    : view(t('validationstatus.validationPassed'), 'success', t('releasevalidation.validateAgainBeforeSubmitting'));
}

function canSubmitValidation(
  validation: AuthoringValidationView | null,
  currentRevision: number,
): boolean {
  return isAuthoringValidationCurrent(validation, currentRevision)
    && validation?.status === 'completed'
    && validation.canSubmit;
}

function releaseDescription(editor: WorkshopAuthoringEditorReadModelV1, locale: Locale = DEFAULT_LOCALE): string | null {
  if (editor.publication?.status === 'failed') {
    return translate(messages, locale, "releasedescription.publicationFailedTheReviewDecisionWasKeptContactA");
  }
  if (editor.publication) return null;
  if (editor.rejection) return translate(messages, locale, "releasedescription.thisVersionWasRejectedCreateANewDraftUsing");
  return null;
}

/* Publication steps: edit → review → publish. */
type ReleaseStepState = Exclude<StageStepState, 'pending'> | 'todo';

export interface ReleaseStep {
  readonly id: 'edit' | 'review' | 'publish';
  readonly label: string;
  readonly state: ReleaseStepState;
  readonly status: string;
}

export function releaseSteps(
  { stage, rejection }: Pick<WorkshopAuthoringEditorReadModelV1, 'stage' | 'rejection'>,
  locale: Locale = DEFAULT_LOCALE,
): readonly ReleaseStep[] {
  const t = (key: keyof typeof messages.en) => translate(messages, locale, key);
  const step = (
    id: ReleaseStep['id'],
    state: StageStepState,
    copy: Readonly<{ label: string; done: string; failed?: string }>,
  ): ReleaseStep => ({
    id,
    label: copy.label,
    state: state === 'pending' ? 'todo' : state,
    status: {
      pending: t('publishstep.notStarted'),
      current: t('releasestep.inProgress'),
      done: copy.done,
      failed: copy.failed ?? '',
    }[state],
  });
  const [edit, review, publish] = stageStepStates(stage);
  // A revision keeps showing the rejection it answers, whatever its own stage.
  return [
    step('edit', rejection ? 'done' : edit, { label: t('releasestep.edit'), done: t('releasestep.done') }),
    step('review', rejection ? 'failed' : review, {
      label: t('reviewstep.review'), done: t('reviewstep.reviewApproved'), failed: t('releasestep.rejected'),
    }),
    step('publish', publish, {
      label: t('publishstep.publish'), done: t('statusCopy.published'), failed: t('validationstatus.validationFailed'),
    }),
  ];
}

/** Validation and submission outcomes appear in the section title's status slot. */
type ReleaseNotice = Readonly<
  | { tone: 'success'; text: FailureMessage }
  | {
      tone: 'error';
      text: FailureMessage;
      /** The copyable report; absent for local checks, which stay plain messages. */
      details: WorkshopFailureDetailsData | null;
    }
  /** A submission whose validation could not finish, so nothing was submitted. */
  | { tone: 'error'; validationFailure: string; details: WorkshopFailureDetailsData }
>;

function IssuesIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="5.75" stroke="currentColor" strokeWidth="1.5" />
      <path d="M8 4.75v3.5m0 2.5h.01" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * Opens the Issues drawer through its visible trigger. The sidebar, tablet bar
 * and phone top bar each render one, and only the one for the current layout
 * is shown, so the drawer opens exactly as if that trigger were pressed.
 */
function openIssuesDrawer() {
  const triggers = [...document.querySelectorAll<HTMLButtonElement>('button[data-has-issues]')]
    .filter((trigger) => !trigger.disabled);
  // Without layout (as in tests) no trigger has boxes; the first one stands in.
  (triggers.find((trigger) => trigger.getClientRects().length > 0) ?? triggers[0])?.click();
}

export interface VersionSubmissionWorkspaceProps {
  editor: WorkshopAuthoringEditorReadModelV1;
}

export function VersionSubmissionWorkspace({
  editor: routeEditor,
}: VersionSubmissionWorkspaceProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const router = usePageRouter();
  const { mutate } = useSWRConfig();
  const { openReplayableCreatedDraft } = useOpenCreatedDraft();
  const {
    applyReleaseCommand,
    editor: lifecycleEditor,
    publicationReadFailure,
    refreshEditor,
    replaceEditor,
    retryPublicationRead,
  } = useDraftEditorLifecycle();
  useLayoutEffect(() => {
    replaceEditor(routeEditor);
  }, [replaceEditor, routeEditor]);
  const currentRevision = useDraftCoordinatorSelector(
    (snapshot) => snapshot.revision,
  );
  const projectionRevision = useDraftCoordinatorSelector(draftProjectionRevision);
  const validationState = useAuthoringValidation();
  const adapter = useMemo(() => ({
    load: () => runPromise(Effect.gen(function* () {
      // Validation may change at the same Draft revision. Mutation recovery
      // must start a fresh read after the operation.
      const loaded = yield* awaitPort(refreshEditor(true));
      return { revision: loaded.draft.revision, value: releaseWorkflowValue(loaded) };
    })),
    save: (_value: ReleaseWorkflowValue, expectedRevision: number) => runPromise(Effect.succeed({ revision: expectedRevision, changed: false })),
  }), [refreshEditor]);
  const releaseController = useDraftSection<ReleaseWorkflowValue>('release', {
    revision: routeEditor.draft.revision,
    value: releaseWorkflowValue(routeEditor),
  }, adapter);
  useDraftWebMcpStructuralAnchor('release');
  const editor = lifecycleEditor;
  const [pending, setPending] = useState<'validation' | 'submit' | 'delete' | 'next' | null>(null);
  const [notice, setNotice] = useState<ReleaseNotice | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const diffState = useDraftDiffProjection(
    editor.draft.draftId,
    projectionRevision,
  );
  const pollFailure = validationState.pollFailure;

  function revalidateAuthoringDashboard() {
    for (const key of authoringDataInvalidations.packageChanged()) {
      void mutate(key);
    }
  }

  function validate() {
    return runPromise(Effect.gen(function* () {
      setPending('validation');
      setNotice(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(releaseController.structural('validate_draft', (expectedRevision) => runPromise(Effect.gen(function* () {
          const nextRun = yield* awaitPort(startValidation(editor.draft.draftId, expectedRevision));
          applyReleaseCommand({ command: 'validate_draft', run: nextRun });
          return { revision: nextRun.revision };
        })), undefined, committedValidationOutcome));
      }).pipe(
        settleAuthoringFailures,
        Effect.catch((error) => Effect.sync(() => {
          setNotice({
            tone: 'error',
            details: workshopAuthoringFailureDetails(error, 'validate_draft') ?? { operation: 'validate_draft', error },
            text: { error, fallbackKey: "versionsubmissionworkspace.fullValidationCouldNotBeStarted" },
          });
        })),
        Effect.ensuring(Effect.sync(() => {
          setPending(null);
        })),
      );
    }));
  }

  function submit() {
    return runPromise(Effect.gen(function* () {
      setPending('submit');
      setNotice(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(releaseController.structural('submit_draft', (expectedRevision) => runPromise(Effect.gen(function* () {
          const outcome = yield* awaitPort(submitDraft(editor.draft.draftId, expectedRevision));
          applyReleaseCommand({ command: 'submit_draft', outcome });
          if (
            outcome.outcome === 'validation_failed'
            && outcome.validation.status === 'failed'
          ) {
            const { code } = outcome.validation.failure;
            setNotice({ tone: 'error', validationFailure: code, details: { code, operation: 'submit_draft' } });
          }
          if (outcome.outcome === 'submitted') {
            setNotice({ tone: 'success', text: { messageKey: "versionsubmissionworkspace.submittedForReviewEditingIsDisabledDuringReview" } });
          }
          return { revision: outcome.validation.revision };
        }))));
      }).pipe(
        settleAuthoringFailures,
        Effect.catch((error) => Effect.sync(() => {
          setNotice({
            tone: 'error',
            details: workshopAuthoringFailureDetails(error, 'submit_draft') ?? { operation: 'submit_draft', error },
            text: { error, fallbackKey: "versionsubmissionworkspace.reviewSubmissionFailed" },
          });
        })),
        Effect.ensuring(Effect.sync(() => {
          setPending(null);
        })),
      );
    }));
  }

  function removePackage() {
    return runPromise(Effect.gen(function* () {
      setPending('delete');
      setNotice(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(deleteUnpublishedPackage(editor.package.packageRecordId));
        revalidateAuthoringDashboard();
        router.push(authoringDashboardPath);
      }).pipe(
        settleAuthoringFailures,
        Effect.catch((error) => Effect.sync(() => {
          setNotice({
            tone: 'error',
            details: workshopAuthoringFailureDetails(error, 'delete_unpublished_package'),
            text: { error, fallbackKey: "versionsubmissionworkspace.theWorkCouldNotBeDeleted" },
          });
          setPending(null);
          setDeleteDialogOpen(false);
        })),
      );
    }));
  }

  function nextVersion() {
    return runPromise(Effect.gen(function* () {
      setPending('next');
      setNotice(null);
      yield* Effect.gen(function* () {
        yield* awaitPort(openReplayableCreatedDraft(
          `next-version:${editor.package.packageRecordId}`,
          (clientRequestId) => createNextVersionDraft(
            editor.package.packageRecordId,
            clientRequestId,
          ),
        ));
      }).pipe(
        settleAuthoringFailures,
        Effect.catch((error) => Effect.sync(() => {
          setNotice({
            tone: 'error',
            details: workshopAuthoringFailureDetails(error, 'create_next_version'),
            text: { error, fallbackKey: "versionsubmissionworkspace.theEditorCouldNotBeOpened" },
          });
        })),
        Effect.ensuring(Effect.sync(() => {
          setPending(null);
        })),
      );
    }));
  }

  const submitReady = canSubmitValidation(validationState.validation, currentRevision);
  const mutationLocked = editor.draft.frozen || pending !== null;
  const submissionLocked = mutationLocked
    || isAuthoringValidationRunActive(validationState.validation);
  const validationRunning = validationState.validation?.purpose === 'draft_gate'
    && validationState.validation.status === 'running';
  const validating = pending === 'validation' || validationRunning;
  const submitDisabled = !editor.permissions.canSubmit || submissionLocked || !submitReady;
  const submitted = editor.submission !== null;
  const steps = releaseSteps(editor, locale);
  const validationView = releaseValidationView(
    validationState.validation,
    validationState.validationUnavailable,
    currentRevision,
    locale,
  );
  const releaseNote = releaseDescription(editor, locale);
  const noticeMessage = notice !== null && 'validationFailure' in notice
    ? translateCopy("versionsubmissionworkspace.nothingWasSubmitted", {
        value1: presentAuthoringValidationFailure(notice.validationFailure, locale),
      })
    : presentAuthoringFailureNotice(notice?.text ?? null, messages, locale);
  const publicationReadDetails = publicationReadFailure === null
    ? null
    : workshopAuthoringFailureDetails(publicationReadFailure.error, 'get_editor_shell');
  const diff = diffState.data?.diff ?? null;
  const currentVersion = diff?.currentPackage.version
    ?? editor.submission?.version
    ?? editor.publication?.version
    ?? null;
  const baseVersion = editor.baseRelease?.version ?? null;
  const versionText = baseVersion && currentVersion
    ? `${baseVersion} → ${currentVersion}`
    : currentVersion ?? baseVersion ?? '—';
  const stats: readonly (readonly [string, string])[] = [
    [translateCopy('releasestats.entries'), String(editor.contentSummary.entryCount)],
    [translateCopy('releasestats.images'), String(editor.contentSummary.assetCount)],
    [translateCopy('releasestats.styles'), String(editor.contentSummary.styleCount)],
    [translateCopy('releasestats.files'), translateCopy('releasestats.filesOfLimit', {
      value1: dymodArchiveFileCount(editor.contentSummary).toLocaleString(locale),
      value2: WORKSHOP_DYMOD_LIMITS.archiveEntries.toLocaleString(locale),
    })],
    [translateCopy('releasestats.version'), versionText],
  ];
  const submitTip = submitted
    ? translateCopy('releaseactions.alreadySubmitted')
    : submitReady
      ? translateCopy('releaseactions.sendsThisVersionToReview')
      : translateCopy('releaseactions.validateFirst');

  return (
    <TooltipProvider delayDuration={250}>
      <section
        aria-labelledby="release-title"
        className="c-ed-section c-pane c-pane--release c-release"
      >
        <SectionHead
          headingId="release-title"
          title={translateCopy("versionsubmissionworkspace.versionsAndSubmission")}
          titleExtras={(
            <HelpHint label={translateCopy("versionsubmissionworkspace.versionsAndSubmission")}>
              {translateCopy("versionsubmissionworkspace.submitForReviewAfterValidationPassesEditingIsDisabled")}</HelpHint>
          )}
          actions={(
            <FeedbackStatus
              className="c-feedback"
              label={translateCopy("releasecard.publicationActions")}
              message={noticeMessage}
              tone={notice?.tone ?? 'error'}
            >
              {notice?.tone === 'error' && notice.details !== null ? (
                <FailureDetails {...notice.details} />
              ) : null}
            </FeedbackStatus>
          )}
        />

        <div className="c-page">
          <div className="c-page__main">
            <ReleaseChanges
              baseVersion={baseVersion}
              diffState={diffState}
              draftId={editor.draft.draftId}
              projectionRevision={projectionRevision}
            />
          </div>

          <aside className="c-page__aside">
            <section aria-labelledby="release-publication-title" className="c-card c-panel">
              <div className="c-sec__head">
                <h4 id="release-publication-title">{translateCopy("releasecard.publication")}</h4>
              </div>
              <ol aria-label={translateCopy("releasecard.publicationSteps")} className="c-steps">
                {steps.map((step, index) => (
                  <li
                    aria-current={step.state === 'current' ? 'step' : undefined}
                    className={`c-step c-step--${step.state}`}
                    data-step={step.id}
                    key={step.id}
                  >
                    <span aria-hidden="true" className="c-step__n">{index + 1}</span>
                    <b>{step.label}</b>
                    <small>{step.status}</small>
                  </li>
                ))}
              </ol>
              {releaseNote ? <p className="c-hint" role="note">{releaseNote}</p> : null}
              {editor.publication?.failure ? (
                <div className="c-workshop-notice" data-tone="warning" role="alert">
                  <span>{presentPublicationFailure(editor.publication.failure, locale)}</span>
                  <FailureDetails compact operation="publication" code={editor.publication.failure.code} stage={editor.publication.failure.classification} />
                </div>
              ) : null}
              {publicationReadFailure ? (
                <div className="c-workshop-notice c-validation__poll" data-tone="warning" role="alert">
                  <span>
                    {translateCopy("versionsubmissionworkspace.publicationStatusCouldNotBeRefreshed")}
                    {presentWorkshopAuthoringFailure(publicationReadFailure.error, undefined, locale)}
                  </span>
                  {publicationReadDetails ? <FailureDetails {...publicationReadDetails} /> : null}
                  <Button onClick={retryPublicationRead} size="sm" type="button" variant="link">
                    {translateCopy("commonrelationshortcut.retry")}
                  </Button>
                </div>
              ) : null}
              <div className="c-validation">
                <div className="c-validation__head">
                  <span>{translateCopy("versionsubmissionworkspace.fullValidation")}</span>
                  <Badge variant={validationView.variant}>{validationView.label}</Badge>
                </div>
                <p className="c-hint">{validationView.text}</p>
                {pollFailure ? (
                  <div className="c-workshop-notice c-validation__poll" data-tone="warning" role="alert">
                    <span>{translateCopy("versionsubmissionworkspace.validationStatusCouldNotBeRefreshedRepeatedly")}{pollFailure}</span>
                    <FailureDetails {...validationState.pollFailureDetails} />
                    <Button onClick={validationState.retryPoll} size="sm" type="button" variant="link">
                      {translateCopy("commonrelationshortcut.retry")}
                    </Button>
                  </div>
                ) : null}
                {validationView.failed ? (
                  <Button
                    className="c-validation__issues"
                    onClick={openIssuesDrawer}
                    size="sm"
                    type="button"
                    variant="link"
                  >
                    <IssuesIcon />
                    {translateCopy("releasevalidation.openIssues")}
                  </Button>
                ) : null}
              </div>
              <div className="c-release-actions">
                <Button
                  aria-busy={validating}
                  title={validating ? translateCopy("versionsubmissionworkspace.validating") : undefined}
                  disabled={!editor.permissions.canValidate || mutationLocked || validationRunning}
                  onClick={() => void validate()}
                  type="button"
                  variant="outline"
                >
                  {validationState.validation?.status === 'queued' ? translateCopy("versionsubmissionworkspace.retryStart") : translateCopy("versionsubmissionworkspace.startValidation")}
                  {validating ? <LoadingIcon data-icon="inline-end" /> : null}
                </Button>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="c-tip-wrap" tabIndex={submitDisabled ? 0 : -1}>
                      <Button
                        aria-busy={pending === 'submit'}
                        title={pending === 'submit' ? translateCopy("versionsubmissionworkspace.submitting") : undefined}
                        disabled={submitDisabled}
                        onClick={() => void submit()}
                        type="button"
                      >
                        {translateCopy("versionsubmissionworkspace.submitForReview")}
                        {pending === 'submit' ? <LoadingIcon data-icon="inline-end" /> : null}
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent side="top">{submitTip}</TooltipContent>
                </Tooltip>
              </div>
              <dl className="c-kv c-release-stats">
                {stats.map(([key, value]) => (
                  <Fragment key={key}>
                    <dt>{key}</dt>
                    <dd>{value}</dd>
                  </Fragment>
                ))}
              </dl>
            </section>

            {editor.rejection ? (
              <section aria-labelledby="release-rejection-title" className="c-card c-panel c-release-rejection">
                <div className="c-sec__head">
                  <h4 id="release-rejection-title">{translateCopy("versionsubmissionworkspace.rejectionFeedback")}</h4>
                  <span className="c-sec__aside">
                    <Badge variant="destructive">{translateCopy("issuerow.manualReview")}</Badge>
                  </span>
                </div>
                <p className="c-release-rejection__reason">{editor.rejection.reason}</p>
                {editor.rejection.feedback.length > 0 ? (
                  <ul className="c-release-rejection__list">
                    {editor.rejection.feedback.map((feedback) => (
                      <li
                        className="c-release-rejection__item"
                        data-feedback-code={feedback.code}
                        key={feedback.feedbackId}
                      >
                        <p className="c-release-rejection__message">{feedback.message}</p>
                        <NavigationLink href={validationLocatorPath(editor.draft.draftId, feedback.locator)}>
                          {translateCopy("issuerow.goTo", { value1: locatorLinkLabel(feedback.locator, locale) })}
                        </NavigationLink>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ) : null}

            {editor.permissions.canCreateNextVersion ? (
              <section aria-labelledby="release-next-title" className="c-danger-zone c-action-zone">
                <div>
                  <b id="release-next-title">{translateCopy("versionsubmissionworkspace.editWork")}</b>
                  <small>{translateCopy("versionsubmissionworkspace.createADraftFromTheLatestPublishedVersion")}</small>
                </div>
                <Button
                  disabled={pending !== null}
                  onClick={() => void nextVersion()}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {pending === 'next' ? translateCopy("versionsubmissionworkspace.opening") : translateCopy("versionsubmissionworkspace.edit")}
                </Button>
              </section>
            ) : null}

            {editor.permissions.canDeletePackage ? (
              <section aria-labelledby="release-delete-title" className="c-danger-zone">
                <div>
                  <b id="release-delete-title">{translateCopy("versionsubmissionworkspace.deleteWork")}</b>
                  <small>{translateCopy("versionsubmissionworkspace.deletionCannotBeUndone")}</small>
                </div>
                <Button
                  className="c-ed-danger"
                  disabled={pending !== null}
                  onClick={() => setDeleteDialogOpen(true)}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {translateCopy("versionsubmissionworkspace.permanentlyDelete")}
                </Button>
              </section>
            ) : null}
          </aside>
        </div>

        <ConfirmDialog
          busy={pending === 'delete'}
          confirmLabel={pending === 'delete' ? translateCopy("styleeditor.deleting") : translateCopy("versionsubmissionworkspace.deleteWork")}
          description={translateCopy("versionsubmissionworkspace.onlyContentThatHasNeverBeenPublishedCanBe")}
          destructive
          onConfirm={() => void removePackage()}
          onOpenChange={setDeleteDialogOpen}
          open={deleteDialogOpen}
          title={translateCopy("versionsubmissionworkspace.deleteThisWork")}
        />
      </section>
    </TooltipProvider>
  );
}
