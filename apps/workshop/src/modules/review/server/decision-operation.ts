import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { reviewFeedbackSchemaV1 } from '@/modules/content/domain/validation';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  runCommittedWorkshopMutation,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  type ReviewDecisionCommandV1,
  type ReviewDecisionReadModelV1,
  type ReviewDecisionRequestCommandV1,
} from '@/modules/review/domain';
import {
  getWorkshopPublicationPlanSelection,
} from '@/modules/publication/server/runtime-configuration';
import {
  startCommittedPublicationWorkflow,
} from '@/modules/publication/server/workflow-start';
import {
  createDrizzleWorkshopValidationCatalogPort,
} from '@daoyuan/validation/server/drizzle-catalog';
import type {
  WorkshopValidationCatalogPort,
} from '@daoyuan/validation/server/catalog';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { v7 as uuidV7 } from 'uuid';

import {
  createWorkshopApprovalPublicationPlanFactory,
  type WorkshopApprovalPublicationPlanFactory,
} from './approval-publication';
import {
  encodeReviewDecisionDetails,
  encodeReviewFeedback,
  encodePublicationBuildPlan,
} from './canonical';
import { isSubmissionCurrentlyPublishable } from './current-publication-policy';
import { createDrizzleWorkshopReviewDecisionPersistence } from './drizzle-decision-persistence';
import { createDrizzleWorkshopReviewReadPersistence } from './drizzle-read-persistence';
import { resolveReviewFeedbackLocator } from './feedback-locator';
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
  projectReviewDecisionTransport,
  reviewMutationTokenMatches,
} from './transport';
import { resolveWorkshopDatabaseCacheNamespace } from '#workshop/provider/database';

type ReviewDecisionMutation = Readonly<{
  value: ReturnType<typeof projectReviewDecisionTransport>;
  decision: ReviewDecisionReadModelV1;
  changed: boolean;
}>;

type WorkshopReviewIdGenerator = () => string;

type CreateWorkshopReviewDecisionOperationOptions<Transaction> = Readonly<{
  readPersistence: Pick<WorkshopReviewReadPersistence<Transaction>, 'readSubmission'>;
  decisionPersistence: WorkshopReviewDecisionPersistence<Transaction>;
  catalog: WorkshopValidationCatalogPort<Transaction>;
  approvalPublicationPlan: WorkshopApprovalPublicationPlanFactory;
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
    const visible = await readReviewSubmission(
      options.readPersistence,
      transaction,
      requestCommand.submissionId,
    );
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

    if (
      command.action === 'reject'
      && command.feedback.flatMap((item) => [
        item.locator,
        ...item.relatedLocators,
      ]).some((locator) => !resolveReviewFeedbackLocator(target.content, locator).ok)
    ) {
      throw reviewFailure('REVIEW_FEEDBACK_LOCATOR_INVALID');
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
    return Object.freeze({
      value: projectReviewDecisionTransport(decision),
      decision,
      changed: true,
    });
  };
}

const readPersistence = createDrizzleWorkshopReviewReadPersistence();
const decisionPersistence = createDrizzleWorkshopReviewDecisionPersistence();
const catalog = createDrizzleWorkshopValidationCatalogPort(resolveWorkshopDatabaseCacheNamespace);

function decideWorkshopReviewSubmission(
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ReviewDecisionRequestCommandV1,
): Promise<ReviewDecisionMutation> {
  return createWorkshopReviewDecisionOperation({
    readPersistence,
    decisionPersistence,
    catalog,
    approvalPublicationPlan: createWorkshopApprovalPublicationPlanFactory(
      getWorkshopPublicationPlanSelection(),
    ),
  })(actor, transaction, command);
}

type WorkshopReviewDecisionStep = (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  command: ReviewDecisionRequestCommandV1,
) => Promise<ReviewDecisionMutation>;

/**
 * Commits a reviewer decision, then starts the publication it approved.
 * Exact approval replays redrive the same publication idempotently.
 */
export function createWorkshopReviewDecisionSubmission(decide: WorkshopReviewDecisionStep) {
  return async function submitReviewDecision(
    identity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
    request: Request,
    command: ReviewDecisionRequestCommandV1,
    environment: Readonly<Record<string, string | undefined>>,
  ): Promise<ReviewDecisionMutation> {
    const result = await runCommittedWorkshopMutation(
      identity,
      request,
      (actor, transaction) => decide(actor, transaction, command),
      environment,
    );
    if (result.decision.outcome === 'approved') {
      await startCommittedPublicationWorkflow(
        result.decision.releasePublication.releasePublicationId,
      );
    }
    return result;
  };
}

export const submitWorkshopReviewDecision = createWorkshopReviewDecisionSubmission(
  decideWorkshopReviewSubmission,
);
