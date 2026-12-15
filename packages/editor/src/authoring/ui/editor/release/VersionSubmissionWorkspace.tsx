'use client';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { FeedbackStatus } from '@daoyuan/ui/feedback';

import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { getWorkshopAuthoringFailureDetails, presentAuthoringFailureNotice, withAuthoringFailureUpload, workshopAuthoringFailureDetails, type AuthoringFailureNotice } from '../../failures';
import type { WorkshopFailureDetailsData } from '@daoyuan/workshop-observability/support';
import { Badge } from '@daoyuan/ui/badge';
import { severityBadgeVariant, workflowStageBadgeVariant } from '@daoyuan/workshop-client/static-ui';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { Button } from '@daoyuan/ui/button';
import { Trash2 } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useLayoutEffect, useMemo, useState } from 'react';
import { useSWRConfig } from 'swr';

import type {
  WorkshopAuthoringDashboardStageV1,
  WorkshopAuthoringEditorReadModelV1,
} from '@daoyuan/editor/authoring/domain';
import {
  NavigationLink,
} from '@daoyuan/workshop-client/shell/NavigationLink';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { SectionHead } from '@daoyuan/ui/section-head';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { ReviewDiffCompact } from '@daoyuan/review/ui/client/ReviewDiffCompact';

import {
  createNextVersionDraft,
  deleteUnpublishedPackage,
} from '../../api/packages';
import {
  startValidation,
  submitDraft,
} from '../../api/release';
import { presentWorkshopAuthoringFailure } from '../../api/request';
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
import { StatusProgress } from '../../dashboard/StatusProgress';
import { formatAbsoluteTime, formatRelativeTime } from '../../dashboard/format';
import { useAuthoringValidation } from '../AuthoringIssues';
import { LoadMoreFindingsButton } from '../LoadMoreFindingsButton';
import {
  draftProjectionRevision,
} from '../data/projection-state';
import {
  useDraftDiffProjection,
} from '../data/release-data';
import {
  isAuthoringValidationCurrent,
  isAuthoringValidationRunActive,
  isAuthoringValidationStale,
  type AuthoringValidationView,
} from '../authoring-validation-state';
import { locatorLinkLabel, validationFindingMessage } from '../issue-presentation';
import { authoringDataInvalidations } from '../../data-keys';
import { presentPublicationFailure } from '@daoyuan/publication/domain/failure-presentation';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';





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
  const otherReleaseStateUnchanged = canonicalizeJson({ ...read.value, validation: null })
    === canonicalizeJson({ ...before.value, validation: null });
  return read.revision === before.revision
    && otherReleaseStateUnchanged
    && run?.purpose === 'draft_gate'
    && run.revision === before.revision
    && run.matchesDraftRevision
    && !run.isStale
    ? { revision: read.revision }
    : null;
}

function validationStatus(
  validation: AuthoringValidationView | null,
  unavailable: boolean,
  currentRevision: number, locale: Locale = DEFAULT_LOCALE,
) {
  if (unavailable) return translate(messages, locale, "validationstatus.unavailable");
  if (!validation) return translate(messages, locale, "validationstatus.notValidated");
  if (validation.status === 'queued') return translate(messages, locale, "validationstatus.queued");
  if (validation.status === 'running') return translate(messages, locale, "validationstatus.running");
  if (validation.status === 'failed') return translate(messages, locale, "validationstatus.validationInterrupted");
  if (validation.purpose === 'submission_evidence') {
    return validation.summary.gate === 'passed'
      ? translate(messages, locale, "validationstatus.passedValidationAtSubmission")
      : translate(messages, locale, "validationstatus.failedValidationAtSubmission");
  }
  return isAuthoringValidationStale(validation, currentRevision)
    ? translate(messages, locale, "validationstatus.reportExpired")
    : validation.summary.gate === 'passed' ? translate(messages, locale, "validationstatus.validationPassed") : translate(messages, locale, "validationstatus.validationFailed");
}

// Running checks are info, a passed gate success, a failed gate destructive; a stale or
// interrupted report needs attention.
function validationBadgeVariant(
  validation: AuthoringValidationView | null,
  unavailable: boolean,
  currentRevision: number,
): 'outline' | 'info' | 'success' | 'warning' | 'destructive' {
  if (unavailable) return 'warning';
  if (!validation) return 'outline';
  if (validation.status === 'queued' || validation.status === 'running') return 'info';
  if (validation.status === 'failed') return 'warning';
  if (validation.purpose === 'draft_gate' && isAuthoringValidationStale(validation, currentRevision)) return 'warning';
  return validation.summary.gate === 'passed' ? 'success' : 'destructive';
}

function canSubmitValidation(
  validation: AuthoringValidationView | null,
  currentRevision: number,
): boolean {
  return isAuthoringValidationCurrent(validation, currentRevision)
    && validation?.status === 'completed'
    && validation.canSubmit;
}

function submissionReadinessDescription(
  validation: AuthoringValidationView | null,
  unavailable: boolean,
  currentRevision: number, locale: Locale = DEFAULT_LOCALE,
): string {
  if (unavailable) {
    return translate(messages, locale, "submissionreadinessdescription.validationResultsCouldNotBeLoaded");
  }
  if (!validation) return translate(messages, locale, "submissionreadinessdescription.validateFirstAfterItPassesSubmitForReview");
  if (validation.status === 'queued' || validation.status === 'running') {
    return translate(messages, locale, "submissionreadinessdescription.validationIsRunningPleaseWait");
  }
  if (validation.status === 'failed') {
    return translate(messages, locale, "submissionreadinessdescription.validationDidNotCompleteRunItAgain");
  }
  if (validation.purpose === 'submission_evidence') {
    return translate(messages, locale, "submissionreadinessdescription.submittedForReview");
  }
  if (isAuthoringValidationStale(validation, currentRevision)) {
    return translate(messages, locale, "submissionreadinessdescription.contentChangedValidateAgain");
  }
  if (validation.summary.gate !== 'passed') {
    return translate(messages, locale, "submissionreadinessdescription.fixTheIssuesBelowAndValidateAgain");
  }
  return validation.canSubmit
    ? translate(messages, locale, "submissionreadinessdescription.validationPassedReadyToSubmitForReview")
    : translate(messages, locale, "submissionreadinessdescription.validateAgainBeforeSubmitting");
}

function releaseDescription(editor: WorkshopAuthoringEditorReadModelV1, locale: Locale = DEFAULT_LOCALE): string | null {
  if (editor.publication?.status === 'succeeded') return null;
  if (editor.publication?.status === 'failed') {
    return translate(messages, locale, "releasedescription.publicationFailedTheReviewDecisionWasKeptContactA");
  }
  if (editor.publication?.status === 'pending' || editor.publication?.status === 'running') return null;
  if (editor.rejection) return translate(messages, locale, "releasedescription.thisVersionWasRejectedCreateANewDraftUsing");
  if (editor.submission) return translate(messages, locale, "versionsubmissionworkspace.submittedForReviewEditingIsDisabledDuringReview");
  return null;
}

/* Publication pipeline: validation → review → publication. */
type ReleasePipelineStepState = 'done' | 'current' | 'failed' | 'pending';

export interface ReleasePipelineStep {
  readonly id: 'validation' | 'review' | 'publish';
  readonly label: string;
  readonly state: ReleasePipelineStepState;
  readonly detail: string | null;
  readonly timestamp: string | null;
}

export interface ReleasePipelineInput {
  readonly validation: AuthoringValidationView | null;
  readonly currentRevision: number;
  readonly submission: WorkshopAuthoringEditorReadModelV1['submission'];
  readonly rejection: WorkshopAuthoringEditorReadModelV1['rejection'];
  readonly publication: WorkshopAuthoringEditorReadModelV1['publication'];
}

function validationStep(input: ReleasePipelineInput, locale: Locale = DEFAULT_LOCALE): ReleasePipelineStep {
  const { validation, currentRevision } = input;
  const base = {
    id: 'validation',
    label: translate(messages, locale, "validationstep.validate"),
    detail: null,
    timestamp: null,
  } as const;
  if (!validation) return { ...base, state: 'pending' };
  if (validation.status === 'queued') return { ...base, state: 'current' };
  if (validation.status === 'running') return { ...base, state: 'current' };
  if (validation.status === 'failed') {
    return { ...base, state: 'failed' };
  }
  if (validation.purpose === 'submission_evidence') {
    return validation.summary.gate === 'passed'
      ? { ...base, state: 'done' }
      : { ...base, state: 'failed' };
  }
  if (isAuthoringValidationStale(validation, currentRevision)) {
    return { ...base, state: 'current' };
  }
  return validation.summary.gate === 'passed'
    ? { ...base, state: 'done' }
    : { ...base, state: 'failed' };
}

function reviewStep(input: ReleasePipelineInput, locale: Locale = DEFAULT_LOCALE): ReleasePipelineStep {
  const base = { id: 'review', label: translate(messages, locale, "reviewstep.review"), timestamp: null } as const;
  if (input.rejection) return { ...base, state: 'failed', detail: translate(messages, locale, "reviewstep.rejectedReviseUsingTheFeedback") };
  if (input.publication) {
    return { ...base, state: 'done', detail: translate(messages, locale, "reviewstep.reviewApproved"), timestamp: input.publication.createdAt };
  }
  if (input.submission) {
    return { ...base, state: 'current', detail: translate(messages, locale, "reviewstep.submittedAt"), timestamp: input.submission.submittedAt };
  }
  return { ...base, state: 'pending', detail: translate(messages, locale, "reviewstep.awaitingSubmission") };
}

function publishStep(input: ReleasePipelineInput, locale: Locale = DEFAULT_LOCALE): ReleasePipelineStep {
  const base = { id: 'publish', label: translate(messages, locale, "publishstep.publish"), timestamp: null } as const;
  const { publication } = input;
  if (!publication) return { ...base, state: 'pending', detail: translate(messages, locale, "publishstep.notStarted") };
  if (publication.status === 'pending' || publication.status === 'running') {
    return { ...base, state: 'current', detail: translate(messages, locale, "publishstep.publicationInProgress"), timestamp: publication.updatedAt };
  }
  if (publication.status === 'failed') {
    return { ...base, state: 'failed', detail: translate(messages, locale, "workflowStatusCopy.publicationFailed"), timestamp: publication.updatedAt };
  }
  return { ...base, state: 'done', detail: translate(messages, locale, "statusCopy.published"), timestamp: publication.updatedAt };
}

export function releasePipelineSteps(
  input: ReleasePipelineInput, locale: Locale = DEFAULT_LOCALE,
): readonly ReleasePipelineStep[] {
  return [validationStep(input, locale), reviewStep(input, locale), publishStep(input, locale)];
}

/* Map to dashboard pipeline stages; show Validating while draft validation runs. */
function releaseDashboardStage(
  stage: WorkshopAuthoringEditorReadModelV1['stage'],
  validation: AuthoringValidationView | null,
): WorkshopAuthoringDashboardStageV1 {
  if (isAuthoringValidationRunActive(validation)) {
    return 'validating';
  }
  return stage;
}

/** Validation and submission outcomes appear in the reserved controls notice slot. */
type ReleaseNotice = Readonly<{
  text: FailureMessage;
} & (
  | { tone: 'success' }
  | {
      tone: 'error';
      /** The copyable report; absent for local checks, which stay plain messages. */
      details: WorkshopFailureDetailsData | null;
    }
)>;

interface ReleaseCardProps {
  title: string;
  titleId: string;
  badge?: React.ReactNode;
  notice?: ReleaseNotice | null;
  danger?: boolean;
  className?: string;
  children: React.ReactNode;
}

function ReleaseCard({
  title,
  titleId,
  badge,
  notice,
  danger,
  className,
  children,
}: ReleaseCardProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const noticeMessage = presentAuthoringFailureNotice(notice?.text ?? null, messages, locale);
  const rootClassName = [
    'c-panel c-release-card',
    danger ? 'c-release-card--danger' : null,
    className,
  ].filter(Boolean).join(' ');

  return (
    <section
      aria-labelledby={titleId}
      className={rootClassName}
    >
      <div className="c-panel__head">
        <h3 className="c-panel__title" id={titleId}>{title}</h3>
        {notice !== undefined ? (
          <div className="c-release-card__feedback-anchor">
            <FeedbackStatus
              className="c-release-card__feedback"
              label={translateCopy("releasecard.publicationActions")}
              message={noticeMessage}
              tone={notice?.tone ?? 'error'}
            >
              {notice?.tone === 'error' && notice.details !== null ? (
                <FailureDetails {...notice.details} />
              ) : null}
            </FeedbackStatus>
          </div>
        ) : null}
        {badge}
      </div>
      {children}
    </section>
  );
}

interface ReleaseActionRowProps {
  title?: string;
  description: React.ReactNode;
  actions: React.ReactNode;
}

function ReleaseActionRow({
  title,
  description,
  actions,
}: ReleaseActionRowProps) {
  return (
    <div className="c-release-card__row">
      <div className="c-release-card__copy">
        {title ? <strong>{title}</strong> : null}
        <p>{description}</p>
      </div>
      <div className="c-release-card__actions">
        {actions}
      </div>
    </div>
  );
}

export interface VersionSubmissionWorkspaceProps {
  editor: WorkshopAuthoringEditorReadModelV1;
}

export function VersionSubmissionWorkspace({
  editor: routeEditor,
}: VersionSubmissionWorkspaceProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const SEVERITY_COPY = { error: translateCopy("severityCopy.error"), warning: translateCopy("severityCopy.warning"), info: translateCopy("severityCopy.notice") } as const;
  const WORKFLOW_STATUS_COPY: Readonly<Record<
  WorkshopAuthoringEditorReadModelV1['stage'],
  string
>> = {
  draft: translateCopy("statusCopy.draft"),
  awaiting_review: translateCopy("statusCopy.awaitingReview"),
  rejected: translateCopy("statusCopy.rejected"),
  approved: translateCopy("statusCopy.approved"),
  publishing: translateCopy("statusCopy.publishing"),
  publish_failed: translateCopy("workflowStatusCopy.publicationFailed"),
  published: translateCopy("statusCopy.published"),
};
  const router = useRouter();
  const { mutate } = useSWRConfig();
  const { openReplayableCreatedDraft } = useOpenCreatedDraft();
  const {
    applyReleaseCommand,
    editor: lifecycleEditor,
    refreshEditor,
    replaceEditor,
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
  const projectionSafe = projectionRevision !== null;
  const pollFailure = validationState.pollFailure;

  function revalidateAuthoringDashboard() {
    for (const key of authoringDataInvalidations.packageChanged()) {
      void mutate(key);
    }
  }

  function releaseFailureDetails(error: unknown, operation: 'validate_draft' | 'submit_draft'): WorkshopFailureDetailsData {
    const failure = getWorkshopAuthoringFailureDetails(error);
    const snapshot = releaseController.readSnapshot();
    const matchesFailure = (snapshot.state === 'error' || snapshot.state === 'conflict')
      && failure.failureId === snapshot.failureId;
    return withAuthoringFailureUpload({
      ...failure,
      code: matchesFailure ? snapshot.code ?? failure.code : failure.code,
      operation: matchesFailure
        ? snapshot.operation ?? operation
        : operation,
    }, error);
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
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setNotice({
            tone: 'error',
            details: releaseFailureDetails(error, 'validate_draft'),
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
            setNotice({ tone: 'error', text: { messageKey: "versionsubmissionworkspace.theCheckServiceCouldNotCompleteValidationNoReview" }, details: { code: outcome.validation.failure.code, operation: 'submit_draft' } });
          }
          if (outcome.outcome === 'submitted') {
            setNotice({ tone: 'success', text: { messageKey: "versionsubmissionworkspace.submittedForReviewEditingIsDisabledDuringReview" } });
          }
          return { revision: outcome.validation.revision };
        }))));
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          setNotice({
            tone: 'error',
            details: releaseFailureDetails(error, 'submit_draft'),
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
        Effect.catchDefect(Effect.fail),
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
        Effect.catchDefect(Effect.fail),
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
  const hasFindings = validationState.findings.length > 0;
  const findingsError = validationState.loadError;
  const hasMoreFindings = validationState.nextOffset !== null;
  const showFindingsSection = hasFindings
    || findingsError !== null
    || hasMoreFindings;
  const showValidationDetails = Boolean(pollFailure)
    || showFindingsSection;
  const showPackageActions = editor.permissions.canCreateNextVersion
    || editor.permissions.canDeletePackage;
  const steps = releasePipelineSteps({
    validation: validationState.validation,
    currentRevision,
    submission: editor.submission,
    rejection: editor.rejection,
    publication: editor.publication,
  }, locale);
  const lastStep = steps[steps.length - 1];
  const releaseNote = releaseDescription(editor, locale);
  const pipelineDetail = steps.find(
    (step) => (
      step.detail !== null
      && (step.state === 'current' || step.state === 'failed')
    ),
  ) ?? (lastStep?.state === 'done' ? lastStep : null);

  return (
    <div className="c-ed-section c-release">
      <SectionHead
        headingId="release-title"
        title={translateCopy("versionsubmissionworkspace.versionsAndSubmission")}
        titleExtras={(
          <HelpHint label={translateCopy("versionsubmissionworkspace.versionsAndSubmission")}>
            {translateCopy("versionsubmissionworkspace.submitForReviewAfterValidationPassesEditingIsDisabled")}</HelpHint>
        )}
        meta={releaseNote ? <p className="c-workshop-notice" role="note">{releaseNote}</p> : undefined}
      />

      <div className={`c-release__layout${showPackageActions ? '' : ' c-release__layout--solo'}`}>
        <ReleaseCard
          badge={<Badge variant={workflowStageBadgeVariant(editor.stage)}>{WORKFLOW_STATUS_COPY[editor.stage]}</Badge>}
          className="c-release-pipeline"
          title={translateCopy("versionsubmissionworkspace.publicationProgress")}
          titleId="release-pipeline-title"
        >
          <div className="c-panel__body c-release-pipeline__body">
            <div className="c-release-pipeline__track">
              <StatusProgress
                stage={releaseDashboardStage(editor.stage, validationState.validation)}
              />
              {pipelineDetail ? (
                <p className="c-release-pipeline__detail" data-state={pipelineDetail.state}>
                  {pipelineDetail.detail}
                  {pipelineDetail.timestamp ? (
                    <>
                      {' '}
                      <time
                        dateTime={pipelineDetail.timestamp}
                        title={formatAbsoluteTime(pipelineDetail.timestamp, locale)}
                      >
                        {formatRelativeTime(pipelineDetail.timestamp, undefined, locale)}
                      </time>
                    </>
                  ) : null}
                </p>
              ) : null}
              {editor.publication?.failure ? (
                <p className="c-workshop-notice c-release-pipeline__failure" data-tone="warning" role="alert">
                  {presentPublicationFailure(editor.publication.failure, locale)}
                </p>
              ) : null}
            </div>
            <dl className="c-release-facts">
              <div className="c-release-facts__row">
                <dt>{translateCopy("versionsubmissionworkspace.draftContent")}</dt>
                <dd>
                  <span className="c-release-facts__meta">
                    {translateCopy("versionsubmissionworkspace.contentCounts", { value1: String(editor.contentSummary.entryCount), value2: String(editor.contentSummary.assetCount), value3: String(editor.contentSummary.styleCount) })}
                  </span>
                </dd>
              </div>
              <div className="c-release-facts__row">
                <dt>{translateCopy("versionsubmissionworkspace.comparisonVersion")}</dt>
                <dd>
                  <strong>{editor.baseRelease?.version ?? translateCopy("versionsubmissionworkspace.firstPublication")}</strong>
                </dd>
              </div>
              <div className="c-release-facts__row">
                <dt>{translateCopy("versionsubmissionworkspace.latestPublishedVersion")}</dt>
                <dd>
                  <strong>{editor.latestRelease?.version ?? translateCopy("versionsubmissionworkspace.notPublished")}</strong>
                  {editor.latestRelease ? (
                    <span className="c-release-facts__meta">
                      {translateCopy("versionsubmissionworkspace.publishedAt")}{' '}
                      <time
                        dateTime={editor.latestRelease.publishedAt}
                        title={formatAbsoluteTime(editor.latestRelease.publishedAt, locale)}
                      >
                        {formatRelativeTime(editor.latestRelease.publishedAt, undefined, locale)}
                      </time>
                    </span>
                  ) : null}
                </dd>
              </div>
            </dl>
          </div>
        </ReleaseCard>

        <div className="c-release__main">
          {editor.rejection ? (
            <section aria-labelledby="release-rejection-title" className="c-release-rejection">
              <div className="c-release-rejection__head">
                <Badge variant="destructive">{translateCopy("issuerow.manualReview")}</Badge>
                <h3 className="c-release-rejection__title" id="release-rejection-title">{translateCopy("versionsubmissionworkspace.rejectionFeedback")}</h3>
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
                      <div className="c-release-rejection__meta">
                        <NavigationLink href={validationLocatorPath(editor.draft.draftId, feedback.locator)}>
                          {translateCopy("issuerow.goTo", { value1: locatorLinkLabel(feedback.locator, locale) })}
                        </NavigationLink>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}

          <ReleaseCard
            badge={(
              <Badge
                variant={validationBadgeVariant(
                  validationState.validation,
                  validationState.validationUnavailable,
                  currentRevision,
                )}
              >
                {validationStatus(
                  validationState.validation,
                  validationState.validationUnavailable,
                  currentRevision,
                  locale,
                )}
              </Badge>
            )}
            className="c-release-validation"
            notice={notice}
            title={translateCopy("versionsubmissionworkspace.fullValidation")}
            titleId="release-validation-title"
          >
            <ReleaseActionRow
              actions={(
                <>
                  <Button
                    className="c-action-button"
                    aria-busy={pending === 'validation' || validationRunning}
                    title={pending === 'validation' || validationRunning ? translateCopy("versionsubmissionworkspace.validating") : undefined}
                    disabled={!editor.permissions.canValidate || mutationLocked || validationRunning}
                    onClick={() => void validate()}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    <span>{validationState.validation?.status === 'queued' ? translateCopy("versionsubmissionworkspace.retryStart") : translateCopy("versionsubmissionworkspace.startValidation")}</span>
                    {pending === 'validation' || validationRunning ? <LoadingIcon className="c-action-button__pending" /> : null}
                  </Button>
                  <Button
                    className="c-action-button"
                    aria-busy={pending === 'submit'}
                    title={pending === 'submit' ? translateCopy("versionsubmissionworkspace.submitting") : undefined}
                    disabled={!editor.permissions.canSubmit || submissionLocked || !submitReady}
                    onClick={() => void submit()}
                    size="sm"
                    type="button"
                  >
                    <span>{translateCopy("versionsubmissionworkspace.submitForReview")}</span>
                    {pending === 'submit' ? <LoadingIcon className="c-action-button__pending" /> : null}
                  </Button>
                </>
              )}
              description={submissionReadinessDescription(
                validationState.validation,
                validationState.validationUnavailable,
                currentRevision, locale,
              )}
            />
            {showValidationDetails ? (
              <div className="c-panel__body c-release-validation__body">
                {pollFailure ? (
                  <div className="c-workshop-notice c-release-validation__poll" data-tone="warning" role="alert">
                    <span>{translateCopy("versionsubmissionworkspace.validationStatusCouldNotBeRefreshedRepeatedly")}{pollFailure}</span>
                    <FailureDetails {...validationState.pollFailureDetails} operation="read_validation_run" />
                    <button
                      className="c-release-validation__retry"
                      onClick={validationState.retryPoll}
                      type="button"
                    >
                      {translateCopy("commonrelationshortcut.retry")}</button>
                  </div>
                ) : null}
                {showFindingsSection ? (
                  <div className="c-release-validation__findings">
                    {hasFindings ? (
                      <ul className="c-ed-issues__list">
                        {validationState.findings.map((finding, index) => (
                          <li
                            className="c-ed-issues__item"
                            data-issue-code={`${finding.ruleId} · ${finding.code}`}
                            key={`${finding.ruleId}:${finding.code}:${index}`}
                          >
                            <div className="c-ed-issues__meta">
                              <Badge variant={severityBadgeVariant(finding.severity)}>
                                {SEVERITY_COPY[finding.severity]}
                              </Badge>
                            </div>
                            <p className="c-ed-issues__message">
                              {validationFindingMessage(finding, locale)}
                            </p>
                            <NavigationLink
                              className="c-ed-issues__link"
                              href={validationLocatorPath(editor.draft.draftId, finding.locator)}
                            >
                              {translateCopy("issuerow.goTo", { value1: locatorLinkLabel(finding.locator, locale) })}
                            </NavigationLink>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {findingsError ? (
                      <p className="c-release-error" role="alert">{findingsError}</p>
                    ) : null}
                    {hasMoreFindings ? (
                      <LoadMoreFindingsButton
                        displayed={validationState.findings.length}
                        total={validationState.totalFindings}
                        pending={validationState.loadingMore}
                        onLoad={() => void validationState.loadMoreFindings()}
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </ReleaseCard>
        </div>

        {showPackageActions ? (
          <div className="c-release__aside">
            {editor.permissions.canCreateNextVersion ? (
              <ReleaseCard title={translateCopy("versionsubmissionworkspace.workActions")} titleId="release-package-actions-title">
                <div className="c-release-card__list">
                  <ReleaseActionRow
                    actions={(
                      <Button
                        disabled={pending !== null}
                        onClick={() => void nextVersion()}
                        size="sm"
                        type="button"
                        variant="outline"
                      >
                        {pending === 'next' ? translateCopy("versionsubmissionworkspace.opening") : translateCopy("versionsubmissionworkspace.edit")}
                      </Button>
                    )}
                    description={translateCopy("versionsubmissionworkspace.createADraftFromTheLatestPublishedVersion")}
                    title={translateCopy("versionsubmissionworkspace.editWork")}
                  />
                </div>
              </ReleaseCard>
            ) : null}
            {editor.permissions.canDeletePackage ? (
              <ReleaseCard danger title={translateCopy("versionsubmissionworkspace.dangerousActions")} titleId="release-danger-title">
                <div className="c-release-card__list">
                  <ReleaseActionRow
                    actions={(
                      <Button
                        aria-label={translateCopy("versionsubmissionworkspace.deleteWork")}
                        disabled={pending !== null}
                        onClick={() => setDeleteDialogOpen(true)}
                        size="sm"
                        type="button"
                        variant="destructive"
                      >
                        <Trash2 aria-hidden="true" data-icon="inline-start" />
                        {translateCopy("versionsubmissionworkspace.deleteWork")}</Button>
                    )}
                    description={translateCopy("versionsubmissionworkspace.deletionCannotBeUndone")}
                    title={translateCopy("versionsubmissionworkspace.deleteWork")}
                  />
                </div>
              </ReleaseCard>
            ) : null}
          </div>
        ) : null}

        <ReleaseCard
          className="c-release-diff"
          title={translateCopy("versionsubmissionworkspace.versionDiff")}
          titleId="release-diff-title"
        >
          <div className="c-panel__body c-release-diff__body">
            <div className="c-release-diff__content">
              {!projectionSafe ? (
                <p className="c-workshop-notice">
                  {translateCopy("versionsubmissionworkspace.saveToViewTheLatestDiff")}</p>
              ) : diffState.data ? (
                <ReviewDiffCompact diff={diffState.data.diff} />
              ) : diffState.isLoading ? (
                <p className="c-workshop-notice">{translateCopy("versionsubmissionworkspace.generatingVersionDiff")}</p>
              ) : (
                <p className="c-workshop-notice" data-tone="warning">
                  {diffState.error instanceof WorkshopDataError
                    && (diffState.error.status === 404 || diffState.error.status === 422)
                    ? translateCopy("versionsubmissionworkspace.theDiffCouldNotBeGeneratedCheckTheDraft")
                    : presentWorkshopAuthoringFailure(
                        diffState.error,
                        translateCopy("versionsubmissionworkspace.theVersionDiffCouldNotBeGenerated"), locale,
                      )}
                </p>
              )}
            </div>
          </div>
        </ReleaseCard>
      </div>

      <ConfirmDialog
        busy={pending === 'delete'}
        confirmLabel={pending === 'delete' ? translateCopy("styleeditor.deleting") : translateCopy("versionsubmissionworkspace.permanentlyDelete")}
        description={translateCopy("versionsubmissionworkspace.onlyContentThatHasNeverBeenPublishedCanBe")}
        destructive
        onConfirm={() => void removePackage()}
        onOpenChange={setDeleteDialogOpen}
        open={deleteDialogOpen}
        title={translateCopy("versionsubmissionworkspace.deleteWork")}
      />
    </div>
  );
}
