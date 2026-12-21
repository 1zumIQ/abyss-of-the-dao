import type { PublicationPlanSelection } from '@daoyuan/publication/domain/build-plan';
import { approvalCatalogReference } from '@daoyuan/publication/server/approval-catalog';
import 'server-only';

import { safeCanonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { workshopScriptEntryIds } from '@daoyuan/domain/entry-content/facts';
import { reviewFeedbackSchemaV1 } from '@daoyuan/review/domain/feedback';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  runCommittedCallerLockedWorkshopMutation,
  type WorkshopCallerLockedRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import type {
  WorkshopReadOnlyRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import {
  reviewSubmissionIdSchema,
  type ReviewDecisionCommandV1,
  type ReviewDecisionReadModelV1,
  type ReviewDecisionRequestCommandV1,
} from '@daoyuan/review/domain';
import type {
  CommittedPublicationWorkflowStarter,
} from '@daoyuan/publication/domain/attempt';
import type {
  WorkshopValidationCatalogPort,
} from '@daoyuan/validation/server/catalog';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { v7 as uuidV7 } from 'uuid';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  createWorkshopApprovalPublicationPlanFactory,
  type WorkshopApprovalPublicationPlanFactory,
} from './approval-publication';
import {
  encodeReviewDecisionDetails,
  encodeReviewFeedback,
  encodePublicationBuildPlan,
} from './canonical';
import { submissionApprovalCatalog } from './current-publication-policy';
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
  readReviewSubmission,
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
  /** Records advisory analysis evidence in a fresh decision's transaction. */
  analysis?: ReviewDecisionAnalysisParticipant<Transaction>;
  generateId?: WorkshopReviewIdGenerator;
  now?: () => string;
}>;

/** The native bodies rejection feedback points into, read from one frozen snapshot. */
export type ReviewFeedbackBodies = Readonly<{
  snapshotHash: string;
  entries: Readonly<Record<string, unknown>>;
}>;

/**
 * Authorizes reading the bodies rejection feedback points into. The returned
 * read runs after the read transaction and before the decision transaction, so
 * private blob reads hold neither; submitted content is frozen, and the
 * decision checks the bodies belong to the snapshot it locked. A decided
 * submission reads none: decisions are final, so its decision transaction
 * replays the stored decision or refuses a different one without them.
 */
export function createWorkshopReviewFeedbackBodyOpener<Transaction>(options: Readonly<{
  persistence: Pick<WorkshopReviewReadPersistence<Transaction>, 'readSubmission'>;
  entryContent: ReviewEntryContentResolverFactory;
}>) {
  return function openFeedbackBodies(
    actor: WorkshopActor,
    transaction: Transaction,
    submissionId: string,
    entryIds: readonly string[],
  ): Promise<() => Promise<ReviewFeedbackBodies | null>> {
    return runPromise(Effect.gen(function* () {
      const submission = yield* readReviewSubmission(options.persistence, transaction, submissionId);
      requireVisibleReviewAccess(actor, submission);
      if (submission.decision !== null) return () => runPromise(Effect.gen(function* () {
    return null;
  }));
      return () => runPromise(Effect.gen(function* () {
    return Object.freeze({
        snapshotHash: submission.queueItem.snapshotHash,
        entries: (yield* readNativeSubmissionEntries(submission, entryIds, options.entryContent)),
      });
  }));
    }));
  };
}

const canonicalEqual = safeCanonicalJsonEquals;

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

  return function decideReviewSubmission(
    actor: WorkshopActor,
    transaction: Transaction,
    requestCommand: ReviewDecisionRequestCommandV1,
    feedbackBodies: ReviewFeedbackBodies | null = null,
  ): Promise<ReviewDecisionMutation> {
    return runPromise(Effect.gen(function* () {
      // Check visibility and the token without retaining a second full snapshot.
      // The locked target below still verifies its content, hashes, and lineage.
      const visible = unwrapReviewPersistence((yield* awaitPort(options.readPersistence.readSubmissionAccess(
        transaction,
        reviewSubmissionIdSchema.parse(requestCommand.submissionId),
      ))));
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
        (yield* awaitPort(options.decisionPersistence.lockDecisionTarget(transaction, {
          actor,
          submissionId: command.submissionId,
          expectedSnapshotHash: command.expectedSnapshotHash,
        }))),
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
        const catalog = yield* awaitPort(options.catalog.readCurrent(transaction));
        const frozen = submissionApprovalCatalog(target.content, catalog);
        if (frozen === null) {
          throw reviewFailure('REVIEW_DEPENDENCY_INVALID');
        }
        approvalCatalog = approvalCatalogReference(frozen);
      }

      if (command.action === 'reject') {
        const locators = command.feedback.flatMap((item) => [item.locator, ...item.relatedLocators]);
        if (feedbackBodies !== null && feedbackBodies.snapshotHash !== target.queueItem.snapshotHash) {
          throw reviewFailure('SUBMISSION_SNAPSHOT_CONFLICT', 'The feedback targets belong to another snapshot');
        }
        // Feedback targets native bodies; a Regex/script entry stores a reference.
        const content = { ...target.content, entries: { ...target.content.entries, ...feedbackBodies?.entries } };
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
              approvalCatalogReference: approvalCatalog.reference,
              approvalCatalogHash: approvalCatalog.approvalCatalogHash,
              frozenAt: now(),
            });
            const encodedBuildPlan = encodePublicationBuildPlan(buildPlan);
            return Object.freeze({
              releasePublicationId,
              initialAttemptId,
              buildPlan,
              buildPlanEnvelope: encodedBuildPlan.envelope,
              buildPlanHash: encodedBuildPlan.sha256,
              approvalCardManifests: approvalCatalog.cardManifests,
            });
          })();
      const decision = unwrapReviewPersistence(
        (yield* awaitPort(options.decisionPersistence.persistDecision(transaction, {
          target,
          decisionId,
          auditEventId,
          publication,
          details,
          detailsEnvelope: encodedDetails.envelope,
          detailsHash: encodedDetails.sha256,
          feedback: encodedFeedback,
        }))),
      );
      // Only a fresh decision joins the participant; replays returned above.
      if (options.analysis && (yield* awaitPort(options.analysis(transaction, {
        decisionId: decision.decisionId,
        submissionId: decision.submissionId,
        packageRecordId: decision.packageRecordId,
        snapshotHash: decision.snapshotHash,
        // The locked target's content was hash-verified and decoded above.
        containsScript: workshopScriptEntryIds(target.content.entries).length > 0,
        viewToken: requestCommand.analysisViewToken ?? null,
      }))) === 'rejected') {
        throw new ReviewDecisionAnalysisRejectedError();
      }
      return Object.freeze({
        value: projectReviewDecisionTransport(decision),
        decision,
        changed: true,
      });
    }));
  };
}

/**
 * Reads the deployment's publication plan selection only when a fresh
 * approval has passed its checks and freezes its plan, so rejections and
 * decision replays never depend on publication signing configuration. A
 * missing or invalid selection still fails that approval in its transaction.
 */
function deferredApprovalPublicationPlan(
  readSelection: () => PublicationPlanSelection,
): WorkshopApprovalPublicationPlanFactory {
  return Object.freeze({
    createPlan: (input) => createWorkshopApprovalPublicationPlanFactory(readSelection()).createPlan(input),
  });
}

/**
 * The Drizzle-backed decision step. The deployment's publication plan
 * selection is read per approval that freezes a publication plan, and every
 * fresh decision joins the bound analysis participant.
 */
export function createDrizzleWorkshopReviewDecisionStep(bindings: Readonly<{
  catalog: WorkshopValidationCatalogPort<WorkshopDatabaseTransaction>;
  entryContent: ReviewEntryContentResolverFactory;
  readPublicationPlanSelection: () => PublicationPlanSelection;
  analysis: ReviewDecisionAnalysisParticipant<WorkshopDatabaseTransaction>;
}>): WorkshopReviewDecisionStep {
  const readPersistence = createDrizzleWorkshopReviewReadPersistence();
  const decisionPersistence = createDrizzleWorkshopReviewDecisionPersistence();
  return Object.freeze({
    openFeedbackBodies: createWorkshopReviewFeedbackBodyOpener({
      persistence: readPersistence,
      entryContent: bindings.entryContent,
    }),
    decide: (actor, transaction, command, feedbackBodies) => createWorkshopReviewDecisionOperation({
      readPersistence,
      decisionPersistence,
      catalog: bindings.catalog,
      approvalPublicationPlan: deferredApprovalPublicationPlan(bindings.readPublicationPlanSelection),
      analysis: bindings.analysis,
    })(actor, transaction, command, feedbackBodies),
  });
}

type WorkshopReviewDecisionStep = Readonly<{
  openFeedbackBodies: ReturnType<typeof createWorkshopReviewFeedbackBodyOpener<WorkshopDatabaseTransaction>>;
  decide: (
    actor: WorkshopActor,
    transaction: WorkshopDatabaseTransaction,
    command: ReviewDecisionRequestCommandV1,
    feedbackBodies: ReviewFeedbackBodies | null,
  ) => Promise<ReviewDecisionMutation>;
}>;

/** The feedback bodies a rejection needs, read outside every transaction. */
const readFeedbackBodies = Effect.fn('review.read-feedback-bodies')(function* (
  step: WorkshopReviewDecisionStep,
  identity: Pick<WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>, 'withReadOnlyActor'>,
  request: Request,
  command: ReviewDecisionRequestCommandV1,
  environment: Readonly<Record<string, string | undefined>>,
): Effect.fn.Return<ReviewFeedbackBodies | null, unknown> {
  if (command.action !== 'reject') return null;
  const entryIds = reviewFeedbackLocatorEntryIds(
    command.feedback.flatMap((item) => [item.locator, ...item.relatedLocators]),
  );
  if (entryIds.length === 0) return null;
  const opened = yield* awaitPort(identity.withReadOnlyActor(
    request,
    (actor, transaction) => step.openFeedbackBodies(actor, transaction, command.submissionId, entryIds),
    environment,
  ));
  // Without an actor the mutation itself refuses the request.
  return opened ? (yield* awaitPort(opened.result())) : null;
});

/**
 * Commits a reviewer decision, then starts the publication it approved.
 * Exact approval replays redrive the same publication idempotently. The decision
 * locks the reviewer and MOD owner Profiles in one order, so identity must not
 * lock the reviewer first: reviewers of each other's MODs would deadlock.
 */
export function createWorkshopReviewDecisionSubmission(
  step: WorkshopReviewDecisionStep,
  startWorkflow: CommittedPublicationWorkflowStarter,
) {
  return function submitReviewDecision(
    identity: WorkshopCallerLockedRequestIdentity<WorkshopDatabaseTransaction>
      & Pick<WorkshopReadOnlyRequestIdentity<WorkshopDatabaseTransaction>, 'withReadOnlyActor'>,
    request: Request,
    command: ReviewDecisionRequestCommandV1,
    environment: Readonly<Record<string, string | undefined>>,
  ): Promise<ReviewDecisionMutation> {
    return runPromise(Effect.gen(function* () {
      const feedbackBodies = yield* readFeedbackBodies(step, identity, request, command, environment);
      const result = yield* awaitPort(runCommittedCallerLockedWorkshopMutation(
        identity,
        request,
        (actor, transaction) => step.decide(actor, transaction, command, feedbackBodies),
        environment,
      ));
      if (result.decision.outcome === 'approved') {
        yield* awaitPort(startWorkflow({
          releasePublicationId: result.decision.releasePublication.releasePublicationId,
          attemptId: null,
        }));
      }
      return result;
    }));
  };
}

