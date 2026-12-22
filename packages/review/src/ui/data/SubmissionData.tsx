'use client';
import { workshopPackageLocalNameOf } from '@daoyuan/content/workshop-identity';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import {
  shouldWithdrawWorkshopData,
  workshopDataMismatch,
} from '@daoyuan/workshop-client/data';
import type {
  ReviewSubmissionSectionQueryV2,
} from '@daoyuan/review/domain';
import { PublicationStatus } from '@daoyuan/review/ui/display/PublicationStatus';
import { RelationsPanel } from '@daoyuan/review/ui/display/RelationsPanel';
import { ResolutionEvidence } from '@daoyuan/review/ui/display/ResolutionEvidence';
import { DecisionResult } from '@daoyuan/review/ui/display/DecisionResult';
import { Hero } from '@daoyuan/review/ui/display/Hero';
import { IndexNav } from '@daoyuan/review/ui/display/IndexNav';
import { ReviewPage } from '@daoyuan/review/ui/review-page';
import {
  reviewPublicationPagePath,
  reviewSubmissionPagePath,
} from '@daoyuan/review/ui/routes';
import { PublicationRetry } from '@daoyuan/review/ui/client/publication-retry';
import {
  ReviewStaleData,
} from '@daoyuan/review/ui/client/review-data-failure';
import { ReviewDecisionForm } from '@daoyuan/review/ui/client/decision-form';
import { ReviewWorkspace } from '@daoyuan/review/ui/client/review-workspace';
import {
  ReviewInlineDataState,
} from '@daoyuan/review/ui/client/inline-data-state';
import { ManagementLoading } from '@daoyuan/workshop-administration/ui/management-loading';
import {
  NavigationLink,
} from '@daoyuan/workshop-client/shell/NavigationLink';
import {
  useReviewPublication,
  useReviewSubmission,
  useReviewSubmissionSection,
} from './hooks';
import { AssetsSectionData } from './AssetsSectionData';
import { DiffData } from './DiffData';
import { EntriesSectionData } from './EntriesSectionData';
import {
  OpeningPresetsSectionData,
} from './OpeningPresetsSectionData';
import { ReadmeSectionData } from './ReadmeSectionData';
import { StylesSectionData } from './StylesSectionData';
import {
  SubmissionModalData,
  isModalTarget,
} from './SubmissionModalData';
import { ValidationData } from './ValidationData';
import { ReviewFrameFailure, reviewDeskCrumbs } from './review-frame';
import { ReviewPresenceNotice, useReviewSubmissionPresence } from './review-presence';
import { useReviewSectionSelection } from './use-review-section-selection';

/** Map historical section queries to flat section anchors; deep links scroll on the initial page. */
const SECTION_ANCHOR_IDS: Readonly<
  Record<ReviewSubmissionSectionQueryV2['kind'], string>
> = {
  package: 'review-package',
  relations: 'review-section-relations',
  entries: 'review-section-entries',
  'opening-presets': 'review-section-presets',
  'opening-preset': 'review-section-presets',
  entry: 'review-section-entries',
  readme: 'review-section-readme',
  styles: 'review-section-styles',
  style: 'review-section-styles',
  assets: 'review-section-assets',
  validation: 'review-section-validation',
  feedback: 'review-section-decision',
};

/**
 * An advisory analysis section the App composes into the review page. Review
 * renders it in the workspace beside the decision and forwards its opaque view
 * token with that decision, but never interprets either.
 */
export type ReviewAnalysisSlot = Readonly<{
  section: ReactNode;
  viewToken: string | null;
  refresh: () => Promise<unknown>;
}>;

/** Review details pair submitted content with validation, diff and publication cards in the release-page sidebar. Decision and dependency tools stay in the right-side workspace. Initial sections reuse prefetched detail; later pages and modal source load on demand. */
export function SubmissionData({
  analysis,
  initialSectionQuery,
  submissionId,
}: Readonly<{
  analysis?: ReviewAnalysisSlot;
  initialSectionQuery: ReviewSubmissionSectionQueryV2 | null;
  submissionId: string;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const crumbs = reviewDeskCrumbs(locale);
  const [sectionQuery, selectSection] = useReviewSectionSelection(
    submissionId,
    initialSectionQuery,
  );
  const detailState = useReviewSubmission(submissionId);
  const detail = detailState.data ?? null;
  const publicationId = detail?.decision?.outcome === 'approved'
    ? detail.decision.releasePublication.releasePublicationId
    : null;
  const publicationState = useReviewPublication(publicationId);
  // Other reviewers on an undecided submission: the second decision fails.
  const presentReviewers = useReviewSubmissionPresence(
    submissionId,
    detail !== null && detail.decision === null,
  );
  // Rejected submissions load precise feedback with the decision instead of requiring page-by-page navigation.
  const feedbackState = useReviewSubmissionSection(
    submissionId,
    detail?.decision?.outcome === 'rejected'
      ? { kind: 'feedback', offset: 0 }
      : null,
  );
  const [workspaceState, setWorkspaceState] = useState({
    open: false,
    submissionId,
    targetId: 'review-section-decision',
  });
  const workspaceReturnFocusRef = useRef<HTMLElement | null>(null);
  const contentNavigationRef = useRef<string | null>(null);
  const workspaceOpen = workspaceState.submissionId === submissionId && workspaceState.open;
  const workspaceTargetId = workspaceState.submissionId === submissionId
    ? workspaceState.targetId
    : 'review-section-decision';
  const openWorkspace = useCallback((targetId = 'review-section-relations') => {
    contentNavigationRef.current = null;
    const activeElement = document.activeElement;
    workspaceReturnFocusRef.current = activeElement instanceof HTMLElement
      && activeElement !== document.body
      ? activeElement
      : null;
    setWorkspaceState({ open: true, submissionId, targetId });
  }, [submissionId]);

  const changeWorkspaceOpen = useCallback((open: boolean) => {
    setWorkspaceState((current) => ({
      open,
      submissionId,
      targetId: current.submissionId === submissionId
        ? current.targetId
        : 'review-section-decision',
    }));
  }, [submissionId]);

  function navigateToContent(targetId: string): void {
    const target = document.getElementById(targetId);
    if (target && target.tabIndex < 0) target.tabIndex = -1;
    contentNavigationRef.current = targetId;
    workspaceReturnFocusRef.current = target;
    changeWorkspaceOpen(false);
  }

  function completeWorkspaceChange(open: boolean): void {
    if (open) return;
    const targetId = contentNavigationRef.current;
    contentNavigationRef.current = null;
    if (targetId === null) return;
    // Navigate after the drawer releases its focus trap and page scroll lock.
    window.location.hash = targetId;
    const target = document.getElementById(targetId);
    target?.scrollIntoView({ block: 'start' });
  }

  const modalTarget = isModalTarget(sectionQuery) ? sectionQuery : null;

  // Scroll each query only once so background refreshes do not move the reader.
  const scrolledQueryRef = useRef('');
  useEffect(() => {
    if (modalTarget || sectionQuery === null || !detail) return;
    const queryKey = `${submissionId}:${JSON.stringify(sectionQuery)}`;
    if (scrolledQueryRef.current === queryKey) return;
    scrolledQueryRef.current = queryKey;
    const targetId = SECTION_ANCHOR_IDS[sectionQuery.kind];
    if (sectionQuery.kind === 'relations' || sectionQuery.kind === 'feedback') {
      const frame = requestAnimationFrame(() => { openWorkspace(targetId); });
      return () => { cancelAnimationFrame(frame); };
    }
    document.getElementById(targetId)?.scrollIntoView();
  }, [modalTarget, sectionQuery, detail, openWorkspace, submissionId]);

  const handledHashRef = useRef('');
  useEffect(() => {
    if (!detail) return;
    const targetId = window.location.hash.slice(1);
    const movedToWorkspace = targetId === 'review-section-decision'
      || targetId === 'review-section-relations'
      || targetId === 'review-section-resolution'
      || targetId.startsWith('review-relation-');
    if (!movedToWorkspace) return;
    const hashKey = `${submissionId}:${targetId}`;
    if (handledHashRef.current === hashKey) return;
    handledHashRef.current = hashKey;
    const frame = requestAnimationFrame(() => { openWorkspace(targetId); });
    return () => { cancelAnimationFrame(frame); };
  }, [detail, openWorkspace, submissionId]);

  // One failure per answer, so re-renders keep the reference its details show.
  const publicationMismatch = useMemo(() => {
    const publication = publicationState.data;
    const submission = detail?.submission;
    return !publication || !submission
      || (publication.packageId === submission.packageId && publication.version === submission.version)
      ? null
      : workshopDataMismatch(
        'The publication data does not match the review submission.',
        { subsystem: 'publication', operation: 'get_publication_status' },
        { code: 'REVIEW_DATA_INTEGRITY_FAILED' },
      );
  }, [detail?.submission, publicationState.data]);

  const accessError = [
    detailState.error,
    publicationState.error,
  ].find(shouldWithdrawWorkshopData);
  const error = accessError
    ?? (!detail ? detailState.error : undefined);

  if (error) {
    return (
      <ReviewPage
        crumbs={crumbs}
        lead={translateCopy("reviewsubmissiondata.reviewThisSubmissionSContentValidationReportAndVersion")}
        title={translateCopy("reviewsubmissiondata.reviewSubmission")}
      >
        <ReviewFrameFailure
          error={error}
          missing={error === detailState.error && !detail ? {
            title: translateCopy("reviewsubmissiondata.thisSubmissionCouldNotBeFound"),
            description: translateCopy("reviewsubmissiondata.itMayHaveBeenWithdrawnWithItsWorkOr"),
          } : undefined}
          onRetry={() => {
            void detailState.mutate();
            if (publicationId) void publicationState.mutate();
          }}
          returnTo={reviewSubmissionPagePath(submissionId, sectionQuery)}
        />
      </ReviewPage>
    );
  }

  const busy = detailState.isLoading || publicationState.isLoading;

  if (!detail) {
    return (
      <ReviewPage
        busy
        crumbs={crumbs}
        lead={translateCopy("reviewsubmissiondata.reviewThisSubmissionSContentValidationReportAndVersion")}
        title={translateCopy("reviewsubmissiondata.reviewSubmission")}
      >
        <ManagementLoading
          description={translateCopy("reviewsubmissiondata.loadingValidationDependencyChecksDiffsAndSubmittedContent")}
          shape="record"
          title={translateCopy("reviewsubmissiondata.loadingSubmittedContent")}
        />
      </ReviewPage>
    );
  }

  const publication = publicationState.data ?? null;
  const staleError = detailState.error
    ?? (publication ? publicationState.error : undefined);
  const mutationsDisabled = Boolean(staleError);
  const { submission } = detail;
  if (publicationMismatch !== null) {
    return (
      <ReviewPage
        crumbs={crumbs}
        lead={translateCopy("reviewsubmissiondata.reviewThisSubmissionSContentValidationReportAndVersion")}
        title={`${submission.displayName} v${submission.version}`}
      >
        <ReviewFrameFailure
          fallbackTitle={translateCopy("reviewerrorview.reviewDataIsTemporarilyUnavailable")}
          contextDescription={translateCopy("reviewerrorview.noSubmissionOrPublicationTaskChangedRetryLaterIf")}
          error={publicationState.error ?? publicationMismatch}
          onRetry={publicationState.mutate}
          returnTo={reviewSubmissionPagePath(submissionId, sectionQuery)}
        />
      </ReviewPage>
    );
  }

  const validationCount = detail.validation.findingCount;
  const diffSummary = detail.diff.summary;
  const diffCount = diffSummary.packageFieldChanges
    + diffSummary.relationChanges
    + diffSummary.entryChanges
    + diffSummary.assetChanges
    + diffSummary.textFileChanges;
  const entryLabels = detail.locatorOptions.entries;
  const modalTitle = modalTarget === null
    ? ''
    : modalTarget.kind === 'entry'
      ? entryLabels.find(({ id }) => id === modalTarget.entryId)?.label
        ?? modalTarget.entryId
      : modalTarget.kind === 'style'
        ? modalTarget.path
        : modalTarget.entryId;

  const reviewChecks = (
    <>
      <RelationsPanel relations={detail.relations} variant="flat" />
      <ResolutionEvidence evidence={detail.resolution} variant="flat" />
    </>
  );
  const publicationDetails = publication ? (
    <PublicationStatus publication={publication}>
      <div className="c-review-publication__footer">
        {publication.canRetry ? (
          <PublicationRetry
            disabled={mutationsDisabled}
            key={publication.attempts.at(-1)?.attemptId
              ?? 'unattempted'}
            releasePublicationId={publication.releasePublicationId}
            targetLabel={translateCopy("reviewpublicationdata.publication", { value1: workshopPackageLocalNameOf(publication.packageId), value2: String(publication.version), value3: String(publication.releasePublicationId) })}
          />
        ) : null}
        <p className="c-pub-note">
          <NavigationLink
            href={reviewPublicationPagePath(
              publication.releasePublicationId,
            )}
          >
            {translateCopy("reviewsubmissiondata.openSeparatePublicationRecord")}</NavigationLink>
        </p>
      </div>
    </PublicationStatus>
  ) : publicationId !== null ? (
    <ReviewInlineDataState
      error={publicationState.error}
      kind="publication"
      onRetry={() => { void publicationState.mutate(); }}
    />
  ) : null;

  const renderWorkspace = (decisionContent: ReactNode) => {
    return (
      <ReviewWorkspace
        analysis={analysis?.section}
        checks={reviewChecks}
        decision={decisionContent}
        onOpen={() => { openWorkspace(); }}
        onOpenChange={changeWorkspaceOpen}
        onOpenChangeComplete={completeWorkspaceChange}
        open={workspaceOpen}
        returnFocusRef={workspaceReturnFocusRef}
        targetId={workspaceTargetId}
      >
        <Hero
          decision={detail.decision}
          publisher={detail.publisher}
          submission={submission}
          summary={detail.summary}
          tags={detail.tags}
        />
        {detail.decision === null ? <ReviewPresenceNotice others={presentReviewers} /> : null}
        <IndexNav
          diffCount={diffCount}
          summary={detail.contentSummary}
          validationCount={validationCount}
        />
        <ReviewStaleData
          error={staleError}
          onRetry={() => {
            void detailState.mutate();
            if (publicationId) void publicationState.mutate();
          }}
        >
          <div className="c-pub-release__layout">
            <div className="c-pub-release__content c-review-main l-stack l-stack--lg">
              {detail.contentSummary.assetCount > 0 ? (
                <AssetsSectionData
                  submissionId={submission.submissionId}
                />
              ) : null}
              {detail.contentSummary.hasReadme ? (
                <ReadmeSectionData
                  submissionId={submission.submissionId}
                />
              ) : null}
              <EntriesSectionData
                onSelectSection={selectSection}
                submissionId={submission.submissionId}
              />
              {detail.contentSummary.styleCount > 0 ? (
                <StylesSectionData
                  onSelectSection={selectSection}
                  submissionId={submission.submissionId}
                />
              ) : null}
              {detail.contentSummary.openingPresetCount > 0 ? (
                <OpeningPresetsSectionData
                  onSelectSection={selectSection}
                  submissionId={submission.submissionId}
                />
              ) : null}
            </div>
            <aside className="c-pub-release__sidebar c-review-aside l-stack">
              <ValidationData
                onOpenRelations={openWorkspace}
                submissionId={submission.submissionId}
                validation={detail.validation}
              />
              <DiffData
                metadata={detail.diff}
                submissionId={submission.submissionId}
              />
              {publicationDetails}
            </aside>
          </div>
        </ReviewStaleData>
      </ReviewWorkspace>
    );
  };

  return (
    <ReviewPage
      busy={busy}
      crumbs={crumbs}
      lead={translateCopy("reviewsubmissiondata.reviewThisSubmissionSContentValidationReportAndVersion")}
      title={`${submission.displayName} v${submission.version}`}
    >
      <div className="c-review-detail l-stack l-stack--lg">
        {detail.decision === null ? (
          <ReviewDecisionForm
            analysisViewToken={analysis?.viewToken ?? null}
            disabled={mutationsDisabled}
            key={`review-decision:${submission.submissionId}`}
            locatorOptions={detail.locatorOptions}
            mutationToken={detail.mutationToken}
            onDecisionCommitted={analysis?.refresh}
            requestedAction={sectionQuery?.kind === 'feedback' ? 'reject' : undefined}
            submissionId={submission.submissionId}
            targetLabel={translateCopy("reviewsubmissiondata.vSubmission", { value1: String(submission.displayName), value2: String(submission.version), value3: workshopPackageLocalNameOf(submission.packageId), value4: String(submission.submissionId) })}
            variant="flat"
          >
            {renderWorkspace}
          </ReviewDecisionForm>
        ) : renderWorkspace(
          <DecisionResult
            decision={detail.decision}
            feedback={feedbackState.data?.kind === 'feedback'
              ? feedbackState.data
              : null}
            key={`review-decision:${submission.submissionId}`}
            onContentNavigate={navigateToContent}
            onSelectSection={selectSection}
            submissionId={submission.submissionId}
            variant="flat"
          />,
        )}
        <SubmissionModalData
          onClose={() => { selectSection(null); }}
          submissionId={submission.submissionId}
          target={modalTarget}
          title={modalTitle}
        />
      </div>
    </ReviewPage>
  );
}
