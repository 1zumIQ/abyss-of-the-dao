import 'server-only';

import { WorkshopIdentityError } from '@/modules/identity/domain';
import {
  commitWorkshopProfileMutation,
} from '@/modules/identity/server/profile-persistence';
import {
  hasWorkshopSession,
  type WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  reviewSubmissionEntryRawTransportSchemaV1,
  WorkshopReviewError,
  type AuthorRejectedRevisionTransportV1,
  type AuthorSubmissionRejectionTransportV1,
  type CreateAuthorRejectedRevisionRequestCommandV1,
  type CreateRejectedRevisionCommandV1,
  type GetReviewAssetPreviewCommandV1,
  type GetReviewSubmissionCommandV1,
  type ListReviewQueueQueryV1,
  type ReviewDecisionRequestCommandV1,
  type ReviewDecisionCommandV1,
  type ReviewDecisionTransportV1,
  type ReviewDiffDataTransportV1,
  type ReviewQueueTransportV1,
  type ReviewSubmissionDetailTransportV1,
  type ReviewSubmissionEntryRawTransportV1,
  type ReviewSubmissionSectionQueryV1,
  type ReviewSubmissionSectionTransportV1,
} from '@/modules/review/domain';

import {
  authorRejectionCasTokenMatches,
  projectAuthorRejectedRevisionTransport,
  projectAuthorSubmissionRejectionTransport,
  projectReviewDecisionTransport,
  projectReviewDiffTransport,
  projectReviewQueueTransport,
  projectReviewSubmissionDetailTransport,
  projectReviewSubmissionSectionTransport,
  reviewMutationTokenMatches,
} from './transport';

import type {
  ReviewSubmissionAssetRead,
} from './persistence';
import type {
  ReviewAssetPreviewRead,
  WorkshopReviewService,
} from './service';
import type { WorkshopWorkflowDispatchResult } from '@/platform/workflow-dispatch';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

/**
 * Post-commit publication dispatch boundary. The implementation owns attempt
 * registration/start persistence and must never be invoked from the approval
 * database transaction.
 */
export type WorkshopApprovalPublicationDispatcher = Readonly<{
  dispatchRegisteredAttempt: (
    releasePublicationId: string,
  ) => Promise<WorkshopWorkflowDispatchResult>;
}>;

export type WorkshopReviewRequestService = Readonly<{
  listQueue: (
    request: Request,
    query: ListReviewQueueQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewQueueTransportV1>;
  getSubmission: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewSubmissionDetailTransportV1>;
  getSubmissionSection: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    query: ReviewSubmissionSectionQueryV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewSubmissionSectionTransportV1>;
  getSubmissionReadme: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<string | null>;
  getSubmissionEntry: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    entryId: string,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewSubmissionEntryRawTransportV1>;
  getSubmissionStyle: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    path: string,
    environment?: WorkshopEnvironment,
  ) => Promise<string>;
  decide: (
    request: Request,
    command: ReviewDecisionRequestCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<Readonly<{ value: ReviewDecisionTransportV1; changed: boolean }>>;
  getDiff: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<ReviewDiffDataTransportV1>;
  getRejection: (
    request: Request,
    command: GetReviewSubmissionCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<AuthorSubmissionRejectionTransportV1>;
  createRejectedRevision: (
    request: Request,
    command: CreateAuthorRejectedRevisionRequestCommandV1,
    environment?: WorkshopEnvironment,
  ) => Promise<Readonly<{
    value: AuthorRejectedRevisionTransportV1;
    changed: boolean;
  }>>;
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

function reviewPermissionRequired(): WorkshopIdentityError {
  return new WorkshopIdentityError(
    'FORBIDDEN',
    'Workshop review permission is required',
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
    if (!outcome) {
      if (await hasWorkshopSession(request, environment)) {
        throw reviewPermissionRequired();
      }
      throw authenticationRequired();
    }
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
        async (actor, transaction) => projectReviewQueueTransport(
          await review.listQueue(actor, transaction, query),
          actor,
        ),
        environment,
      );
    },

    getSubmission(request, command, environment) {
      return read(
        request,
        async (actor, transaction) => projectReviewSubmissionDetailTransport(
          await review.getSubmission(
            actor,
            transaction,
            command.data.submissionId,
          ),
        ),
        environment,
      );
    },

    getSubmissionSection(request, command, query, environment) {
      return read(
        request,
        async (actor, transaction) => projectReviewSubmissionSectionTransport(
          await review.getSubmission(
            actor,
            transaction,
            command.data.submissionId,
          ),
          query,
        ),
        environment,
      );
    },

    getSubmissionReadme(request, command, environment) {
      return read(
        request,
        async (actor, transaction) => (
          await review.getSubmission(
            actor,
            transaction,
            command.data.submissionId,
          )
        ).content.data.readme,
        environment,
      );
    },

    getSubmissionEntry(request, command, entryId, environment) {
      return read(
        request,
        async (actor, transaction) => {
          const detail = await review.getSubmission(
            actor,
            transaction,
            command.data.submissionId,
          );
          const entry = detail.content.data.entries[entryId];
          if (!entry) {
            throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Review entry not found');
          }
          return reviewSubmissionEntryRawTransportSchemaV1.parse({
            entryId,
            type: entry.type,
            content: entry.content,
          });
        },
        environment,
      );
    },

    getSubmissionStyle(request, command, path, environment) {
      return read(
        request,
        async (actor, transaction) => {
          const detail = await review.getSubmission(
            actor,
            transaction,
            command.data.submissionId,
          );
          const source = detail.content.data.styles[path];
          if (source === undefined) {
            throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Review style not found');
          }
          return source;
        },
        environment,
      );
    },

    async decide(request, command, environment) {
      const result = await mutate(
        request,
        async (actor, transaction) => {
          const detail = await review.getSubmission(
            actor,
            transaction,
            command.submissionId,
          );
          if (!reviewMutationTokenMatches(detail.submission, command.mutationToken)) {
            throw new WorkshopReviewError(
              'SUBMISSION_SNAPSHOT_CONFLICT',
              'The reviewer mutation token is stale',
            );
          }
          const identity = {
            submissionId: command.submissionId,
            expectedSnapshotHash: detail.submission.snapshotHash,
          } as const;
          let internalCommand: ReviewDecisionCommandV1;
          switch (command.action) {
            case 'approve':
              internalCommand = {
                ...identity,
                action: 'approve',
                note: command.note,
              };
              break;
            case 'reject':
              internalCommand = {
                ...identity,
                action: 'reject',
                reason: command.reason,
                feedback: command.feedback,
              };
              break;
          }
          return review.decide(actor, transaction, internalCommand);
        },
        environment,
      );
      if (
        result.changed
        && result.decision.outcome === 'approved'
      ) {
        await approvalDispatcher.dispatchRegisteredAttempt(
          result.decision.releasePublication.releasePublicationId,
        );
      }
      return Object.freeze({
        value: projectReviewDecisionTransport(result.decision),
        changed: result.changed,
      });
    },

    getDiff(request, command, environment) {
      return read(
        request,
        async (actor, transaction) => projectReviewDiffTransport(
          await review.getDiff(
            actor,
            transaction,
            command.data.submissionId,
          ),
        ),
        environment,
      );
    },

    getRejection(request, command, environment) {
      return read(
        request,
        async (actor, transaction) => projectAuthorSubmissionRejectionTransport(
          await review.getRejection(
            actor,
            transaction,
            command.data.submissionId,
          ),
        ),
        environment,
      );
    },

    createRejectedRevision(request, command, environment) {
      return mutate(
        request,
        async (actor, transaction) => {
          const rejection = await review.getRejection(
            actor,
            transaction,
            command.submissionId,
          );
          if (!authorRejectionCasTokenMatches(
            rejection,
            command.revisionCasToken,
          )) {
            throw new WorkshopReviewError(
              'REVIEW_REVISION_CONFLICT',
              'The author rejection CAS token is stale',
            );
          }
          const internalCommand: CreateRejectedRevisionCommandV1 = {
            submissionId: command.submissionId,
            expectedSnapshotHash: rejection.snapshotHash,
          };
          const result = await review.createRejectedRevision(
            actor,
            transaction,
            internalCommand,
          );
          return {
            value: projectAuthorRejectedRevisionTransport(result.value),
            changed: result.changed,
          };
        },
        environment,
      );
    },

    async getAssetPreview(request, command, environment) {
      const asset = await read<ReviewSubmissionAssetRead>(
        request,
        (actor, transaction) => review.prepareAssetPreview(actor, transaction, command.data),
        environment,
      );
      return review.openAssetPreview(asset, { signal: request.signal });
    },
  });
}
