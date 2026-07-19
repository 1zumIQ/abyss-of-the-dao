import 'server-only';

import { WorkshopIdentityError } from '@/modules/identity/domain';
import {
  commitWorkshopProfileMutation,
  type WorkshopRequestIdentity,
} from '@/modules/identity/server';
import type {
  AcquireReviewClaimCommandV1,
  ApproveSubmissionCommandV1,
  CreateRejectedRevisionCommandV1,
  GetReviewAssetPreviewCommandV1,
  GetReviewSubmissionCommandV1,
  ListReviewQueueQueryV1,
  RejectedRevisionReadModelV1,
  RejectSubmissionCommandV1,
  ReleaseReviewClaimCommandV1,
  ReviewClaimReadModelV1,
  ReviewDecisionReadModelV1,
  ReviewDiffDataV1,
  ReviewQueueReadModelV1,
  ReviewSubmissionDetailReadModelV1,
  SubmissionRejectionReadModelV1,
} from '@/modules/review/domain';

import type {
  ReviewSubmissionAssetRead,
} from './persistence';
import type {
  ReviewAssetPreviewRead,
  WorkshopReviewService,
} from './service';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

/**
 * Post-commit publication dispatch boundary. The implementation owns attempt
 * registration/start persistence and must never be invoked from the approval
 * database transaction.
 */
export type WorkshopApprovalPublicationDispatcher = Readonly<{
  dispatchRegisteredAttempt: (releasePublicationId: string) => Promise<void>;
}>;

export type WorkshopReviewRequestService = Readonly<{
  listQueue: (
    request: Request,
    query: ListReviewQueueQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewQueueReadModelV1>;
  getSubmission: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewSubmissionDetailReadModelV1>;
  acquireClaim: (
    request: Request,
    command: AcquireReviewClaimCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<Readonly<{
    value: Readonly<{
      submissionId: string;
      advisoryClaim: ReviewClaimReadModelV1 | null;
    }>;
    changed: boolean;
  }>>;
  releaseClaim: (
    request: Request,
    command: ReleaseReviewClaimCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<Readonly<{
    value: Readonly<{
      submissionId: string;
      advisoryClaim: ReviewClaimReadModelV1 | null;
    }>;
    changed: boolean;
  }>>;
  decide: (
    request: Request,
    command: ApproveSubmissionCommandV1 | RejectSubmissionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<Readonly<{ value: ReviewDecisionReadModelV1; changed: boolean }>>;
  getDiff: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewDiffDataV1>;
  getRejection: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<SubmissionRejectionReadModelV1>;
  createRejectedRevision: (
    request: Request,
    command: CreateRejectedRevisionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<Readonly<{ value: RejectedRevisionReadModelV1; changed: boolean }>>;
  getAssetPreview: (
    request: Request,
    command: GetReviewAssetPreviewCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewAssetPreviewRead>;
}>;

function authenticationRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'AUTHENTICATION_REQUIRED',
    'A verified Discord session is required for Workshop review',
  );
}

export function createWorkshopReviewRequestService<Transaction>(
  identity: WorkshopRequestIdentity<Transaction>,
  review: WorkshopReviewService<Transaction>,
  approvalDispatcher: WorkshopApprovalPublicationDispatcher,
): WorkshopReviewRequestService {
  async function read<Result>(
    request: Request,
    operation: Parameters<WorkshopRequestIdentity<Transaction>['withExistingActor']>[1],
    environment: WorkshopEnvironment | undefined,
  ): Promise<Result> {
    const outcome = await identity.withExistingActor(
      request,
      operation,
      environment,
    );
    if (!outcome) throw authenticationRequired();
    return outcome.result as Result;
  }

  async function mutate<Result>(
    request: Request,
    operation: (
      actor: Parameters<Parameters<
        WorkshopRequestIdentity<Transaction>['withMutationActor']
      >[1]>[0],
      transaction: Transaction,
    ) => Promise<Result>,
    environment: WorkshopEnvironment | undefined,
  ): Promise<Result> {
    const outcome = await identity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await operation(actor, transaction),
      ),
      environment,
    );
    return outcome.result;
  }

  return Object.freeze({
    listQueue(request, query, environment) {
      return read(
        request,
        (actor, transaction) => review.listQueue(actor, transaction, query),
        environment,
      );
    },

    getSubmission(request, command, environment) {
      return read(
        request,
        (actor, transaction) => review.getSubmission(
          actor,
          transaction,
          command.data.submissionId,
        ),
        environment,
      );
    },

    async acquireClaim(request, command, environment) {
      const result = await mutate(
        request,
        (actor, transaction) => review.acquireClaim(actor, transaction, command),
        environment,
      );
      return Object.freeze({
        value: Object.freeze({
          submissionId: result.submissionId,
          advisoryClaim: result.advisoryClaim,
        }),
        changed: result.changed,
      });
    },

    async releaseClaim(request, command, environment) {
      const result = await mutate(
        request,
        (actor, transaction) => review.releaseClaim(actor, transaction, command),
        environment,
      );
      return Object.freeze({
        value: Object.freeze({
          submissionId: result.submissionId,
          advisoryClaim: result.advisoryClaim,
        }),
        changed: result.changed,
      });
    },

    async decide(request, command, environment) {
      const result = await mutate(
        request,
        (actor, transaction) => review.decide(actor, transaction, command),
        environment,
      );
      if (
        result.changed
        && result.decision.outcome === 'approved'
      ) {
        try {
          await approvalDispatcher.dispatchRegisteredAttempt(
            result.decision.releasePublication.releasePublicationId,
          );
        } catch {
          // Approval is already committed. The dispatcher persists a safe start
          // failure and the explicit reviewer retry endpoint owns recovery.
        }
      }
      return Object.freeze({ value: result.decision, changed: result.changed });
    },

    getDiff(request, command, environment) {
      return read(
        request,
        (actor, transaction) => review.getDiff(
          actor,
          transaction,
          command.data.submissionId,
        ),
        environment,
      );
    },

    getRejection(request, command, environment) {
      return read(
        request,
        (actor, transaction) => review.getRejection(
          actor,
          transaction,
          command.data.submissionId,
        ),
        environment,
      );
    },

    createRejectedRevision(request, command, environment) {
      return mutate(
        request,
        (actor, transaction) => review.createRejectedRevision(
          actor,
          transaction,
          command,
        ),
        environment,
      );
    },

    async getAssetPreview(request, command, environment) {
      const asset = await read<ReviewSubmissionAssetRead>(
        request,
        (actor, transaction) => review.prepareAssetPreview(actor, transaction, command.data),
        environment,
      );
      return review.openAssetPreview(asset);
    },
  });
}
