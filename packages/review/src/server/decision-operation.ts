import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { reviewFeedbackSchemaV1 } from '@daoyuan/review/domain/feedback';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  runCommittedCallerLockedWorkshopMutation,
  type WorkshopCallerLockedRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  reviewSubmissionIdSchema,
  type ReviewDecisionCommandV1,
  type ReviewDecisionReadModelV1,
  type ReviewDecisionRequestCommandV1,
} from '@daoyuan/review/domain';
import type {
  CommittedPublicationWorkflowStarter,
} from '@daoyuan/publication/server/workflow-start';
import type {
  WorkshopValidationCatalogPort,
} from '@daoyuan/validation/server/catalog';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { v7 as uuidV7 } from 'uuid';

import {
  createWorkshopApprovalPublicationPlanFactory,
  type WorkshopApprovalPublicationPlanFactory,
  type WorkshopApprovalPublicationPlanSelection,
} from './approval-publication';
import {
  encodeReviewDecisionDetails,
  encodeReviewFeedback,
  encodePublicationBuildPlan,
} from './canonical';
import { isSubmissionCurrentlyPublishable } from './current-publication-policy';
import {
  ReviewDecisionAnalysisRejectedError,
  type ReviewDecisionAnalysisParticipant,
} from './decision-participant';
import { createDrizzleWorkshopReviewDecisionPersistence } from './drizzle-decision-persistence';
import { createDrizzleWorkshopReviewReadPersistence } from './drizzle-read-persistence';
import { resolveReviewFeedbackLocator, reviewFeedbackLocatorEntryIds } from './feedback-locator';
import type {
  WorkshopReviewDecisionPersistence,
  WorkshopReviewReadPersistence,
} from './persistence';
import {
  requireVisibleReviewAccess,
  reviewFailure,
  unwrapReviewPersistence,
} from './review-access';
import {
  readNativeSubmissionEntries,
  type ReviewEntryContentResolverFactory,
} from './submission-entry-source';
import {
  projectReviewDecisionTransport,
  reviewMutationTokenMatches,
} from './transport';

type ReviewDecisionMutation = Readonly<{
  value: ReturnType<typeof projectReviewDecisionTransport>;
  decision: ReviewDecisionReadModelV1;
  changed: boolean;
}>;

type WorkshopReviewIdGenerator = () => string;

type CreateWorkshopReviewDecisionOperationOptions<Transaction> = Readonly<{
  readPersistence: Pick<WorkshopReviewReadPersistence<Transaction>, 'readSubmissionAccess'>;
  decisionPersistence: WorkshopReviewDecisionPersistence<Transaction>;
  catalog: WorkshopValidationCatalogPort<Transaction>;
  approvalPublicationPlan: WorkshopApprovalPublicationPlanFactory;
  /** Reads the Regex/script bodies that rejection feedback points into. */
  entryContent: ReviewEntryContentResolverFactory;
  /** Records advisory analysis evidence in a fresh decision's transaction. */
  analysis?: ReviewDecisionAnalysisParticipant<Transaction>;
  generateId?: WorkshopReviewIdGenerator;
  now?: () => string;
}>;

function canonicalEqual(left: unknown, right: unknown): boolean {
  try {
    return requireCanonicalJson(left) === requireCanonicalJson(right);
  } catch {
    return false;
  }
}

function replayMatches(
  existing: ReviewDecisionReadModelV1,
  command: ReviewDecisionCommandV1,
): boolean {
  switch (command.action) {
    case 'approve':
      return existing.outcome === 'approved' && existing.note === command.note;
    case 'reject':
      return existing.outcome === 'rejected'
        && existing.reason === command.reason
        && canonicalEqual(
          existing.feedback.map(({ message, locator, relatedLocators }) => ({
            message,
            locator,
            relatedLocators,
          })),
          command.feedback,
        );
  }
}

export function createWorkshopReviewDecisionOperation<Transaction>(
  options: CreateWorkshopReviewDecisionOperationOptions<Transaction>,
) {
  const generateId = options.generateId ?? uuidV7;
  const now = options.now ?? (() => new Date().toISOString());

  return async function decideReviewSubmission(
    actor: WorkshopActor,
    transaction: Transaction,
    requestCommand: ReviewDecisionRequestCommandV1,
  ): Promise<ReviewDecisionMutation> {
    // Check visibility and the token without retaining a second full snapshot.
    // The locked target below still verifies its content, hashes, and lineage.
    const visible = unwrapReviewPersistence(await options.readPersistence.readSubmissionAccess(
      transaction,
      reviewSubmissionIdSchema.parse(requestCommand.submissionId),
    ));
    requireVisibleReviewAccess(actor, visible);
    if (!reviewMutationTokenMatches(
      visible.queueItem,
      requestCommand.mutationToken,
    )) {
      throw reviewFailure(
        'SUBMISSION_SNAPSHOT_CONFLICT',
        'The reviewer mutation token is stale',
      );
    }

    const identity = {
      submissionId: requestCommand.submissionId,
      expectedSnapshotHash: visible.queueItem.snapshotHash,
    } as const;
    const command: ReviewDecisionCommandV1 = requestCommand.action === 'approve'
      ? { ...identity, action: 'approve', note: requestCommand.note }
      : {
          ...identity,
          action: 'reject',
          reason: requestCommand.reason,
          feedback: requestCommand.feedback,
        };
    const target = unwrapReviewPersistence(
      await options.decisionPersistence.lockDecisionTarget(transaction, {
        actor,
        submissionId: command.submissionId,
        expectedSnapshotHash: command.expectedSnapshotHash,
      }),
    );
    if (target.decision !== null) {
      if (!replayMatches(target.decision, command)) {
        throw reviewFailure('SUBMISSION_ALREADY_DECIDED');
      }
      return Object.freeze({
        value: projectReviewDecisionTransport(target.decision),
        decision: target.decision,
        changed: false,
      });
    }

    if (
      command.action === 'approve'
      && target.queueItem.packageType === 'mod'
      && target.modOwnerProfileStatus !== 'active'
    ) {
      throw reviewFailure('REVIEW_OWNER_INELIGIBLE');
    }

    let approvalCatalog = null;
    if (command.action === 'approve') {
      const catalog = await options.catalog.readCurrent(transaction);
      if (!isSubmissionCurrentlyPublishable(target.content, catalog)) {
        throw reviewFailure('REVIEW_DEPENDENCY_INVALID');
      }
      approvalCatalog = catalog;
    }

    if (command.action === 'reject') {
      const locators = command.feedback.flatMap((item) => [item.locator, ...item.relatedLocators]);
      // Feedback targets native bodies; a Regex/script entry stores a reference.
      const nativeEntries = await readNativeSubmissionEntries(
        target,
        reviewFeedbackLocatorEntryIds(locators),
        options.entryContent,
      );
      const content = { ...target.content, entries: { ...target.content.entries, ...nativeEntries } };
      if (locators.some((locator) => !resolveReviewFeedbackLocator(content, locator).ok)) {
        throw reviewFailure('REVIEW_FEEDBACK_LOCATOR_INVALID');
      }
    }
    const feedback = command.action === 'approve'
      ? []
      : command.feedback.map((input) => reviewFeedbackSchemaV1.parse({
          source: 'review',
          feedbackId: generateId(),
          code: 'review_feedback',
          message: input.message,
          locator: input.locator,
          relatedLocators: input.relatedLocators,
        }));
    const details = command.action === 'approve'
      ? { outcome: 'approved' as const, note: command.note }
      : {
          outcome: 'rejected' as const,
          reason: command.reason,
          feedback,
        };
    const encodedDetails = encodeReviewDecisionDetails(details);
    const encodedFeedback = feedback.map((value) => {
      const encoded = encodeReviewFeedback(value);
      return Object.freeze({
        value,
        envelope: encoded.envelope,
        hash: encoded.sha256,
      });
    });
    const decisionId = generateId();
    const auditEventId = generateId();
    const publication = approvalCatalog === null
      ? null
      : (() => {
          const releasePublicationId = generateId();
          const plannedReleaseId = generateId();
          const initialAttemptId = generateId();
          const lineage = target.queueItem;
          const buildPlan = options.approvalPublicationPlan.createPlan({
            plannedReleaseId,
            sourceLineage: {
              releasePublicationId,
              approvalDecisionId: decisionId,
              submissionId: lineage.submissionId,
              packageRecordId: lineage.packageRecordId,
              workItemId: lineage.workItemId,
              snapshotId: lineage.snapshotId,
              snapshotHash: lineage.snapshotHash,
              validationRunId: lineage.validationRunId,
              rulesetVersion: lineage.rulesetVersion,
              reportHash: lineage.reportHash,
              contentHash: lineage.contentHash,
              packageId: lineage.packageId,
              version: lineage.version,
              baseReleaseId: target.baseReleaseId,
            },
            approvalCatalog: approvalCatalog.envelope,
            approvalCatalogHash: approvalCatalog.catalogHash,
            frozenAt: now(),
          });
          const encodedBuildPlan = encodePublicationBuildPlan(buildPlan);
          return Object.freeze({
            releasePublicationId,
            initialAttemptId,
            buildPlan,
            buildPlanEnvelope: encodedBuildPlan.envelope,
            buildPlanHash: encodedBuildPlan.sha256,
          });
        })();
    const decision = unwrapReviewPersistence(
      await options.decisionPersistence.persistDecision(transaction, {
        target,
        decisionId,
        auditEventId,
        publication,
        details,
        detailsEnvelope: encodedDetails.envelope,
        detailsHash: encodedDetails.sha256,
        feedback: encodedFeedback,
      }),
    );
    // Only a fresh decision joins the participant; replays returned above.
    if (options.analysis && await options.analysis(transaction, {
      decisionId: decision.decisionId,
      submissionId: decision.submissionId,
      packageRecordId: decision.packageRecordId,
      snapshotHash: decision.snapshotHash,
      viewToken: requestCommand.analysisViewToken ?? null,
    }) === 'rejected') {
      throw new ReviewDecisionAnalysisRejectedError();
    }
    return Object.freeze({
      value: projectReviewDecisionTransport(decision),
      decision,
      changed: true,
    });
  };
}

/**
 * The Drizzle-backed decision step. The deployment's publication plan
 * selection is read per decision, after an enabled request reaches it, and
 * every fresh decision joins the bound analysis participant.
 */
export function createDrizzleWorkshopReviewDecisionStep(bindings: Readonly<{
  catalog: WorkshopValidationCatalogPort<WorkshopDatabaseTransaction>;
  entryContent: ReviewEntryContentResolverFactory;
  readPublicationPlanSelection: () => WorkshopApprovalPublicationPlanSelection;
  analysis: ReviewDecisionAnalysisParticipant<WorkshopDatabaseTransaction>;
}>): WorkshopReviewDecisionStep {
  const readPersistence = createDrizzleWorkshopReviewReadPersistence();
  const decisionPersistence = createDrizzleWorkshopReviewDecisionPersistence();
  return (actor, transaction, command) => createWorkshopReviewDecisionOperation({
    readPersistence,
    decisionPersistence,
    catalog: bindings.catalog,
    entryContent: bindings.entryContent,
    approvalPublicationPlan: createWorkshopApprovalPublicationPlanFactory(
      bindings.readPublicationPlanSelection(),
    ),
    analysis: bindings.analysis,
  })(actor, transaction, command);
}

type WorkshopReviewDecisionStep = (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ReviewDecisionRequestCommandV1,
) => Promise<ReviewDecisionMutation>;

/**
 * Commits a reviewer decision, then starts the publication it approved.
 * Exact approval replays redrive the same publication idempotently. The decision
 * locks the reviewer and MOD owner Profiles in one order, so identity must not
 * lock the reviewer first: reviewers of each other's MODs would deadlock.
 */
export function createWorkshopReviewDecisionSubmission(
  decide: WorkshopReviewDecisionStep,
  startWorkflow: CommittedPublicationWorkflowStarter,
) {
  return async function submitReviewDecision(
    identity: WorkshopCallerLockedRequestIdentity<WorkshopDatabaseTransaction>,
    request: Request,
    command: ReviewDecisionRequestCommandV1,
    environment: Readonly<Record<string, string | undefined>>,
  ): Promise<ReviewDecisionMutation> {
    const result = await runCommittedCallerLockedWorkshopMutation(
      identity,
      request,
      (actor, transaction) => decide(actor, transaction, command),
      environment,
    );
    if (result.decision.outcome === 'approved') {
      await startWorkflow(
        result.decision.releasePublication.releasePublicationId,
      );
    }
    return result;
  };
}

