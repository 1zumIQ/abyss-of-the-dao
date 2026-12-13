import 'server-only';

import { z } from 'zod';
import { WORKSHOP_PACKAGE_TYPES, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import {
  hasWorkshopReviewCapability,
  requireWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  WORKSHOP_PUBLICATION_STATUS_MAX_ATTEMPTS,
  workshopPublicationOperationsDataSchema,
  workshopPublicationStatusDataSchemaV1,
  type WorkshopPublicationOperationsQuery,
  type WorkshopPublicationStatusDataV1,
} from '@daoyuan/publication/domain/browser-transport';
import {
  packageReleaseIdSchema,
} from '@daoyuan/domain/mod-content/release-identity';
import {
  publicationAttemptDataSchemaV1,
} from '@daoyuan/publication/domain/attempt';
import {
  releasePublicationIdSchema,
  releasePublicationStatusSchema,
} from '@daoyuan/publication/domain/release-publication';
import type {
  createPublicationAdministrationReads,
} from '@daoyuan/publication/server/administration-read';
import { publicationError } from '@daoyuan/publication/server/publication-error';
import {
  requirePublicationReviewAccess,
} from '@daoyuan/publication/server/publication-review-authorization';
import {
  reviewPublicationTasksSchemaV1,
  type ReviewPublicationApprovalV1,
  type ReviewPublicationTasksV1,
} from '@daoyuan/review/domain';
import * as Effect from 'effect/Effect';
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

const publicationStatusReadSchema = z.object({
  releasePublicationId: releasePublicationIdSchema,
  packageId: packageIdSchemaV1,
  version: packageVersionSchema,
  status: releasePublicationStatusSchema,
  canRetry: z.boolean(),
  releaseId: packageReleaseIdSchema.nullable(),
  attemptCount: z.number().int().nonnegative().safe(),
  attempts: z.array(publicationAttemptDataSchemaV1)
    .max(WORKSHOP_PUBLICATION_STATUS_MAX_ATTEMPTS),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});

function publicationOperationPackageTypes(
  actor: WorkshopActor,
): readonly WorkshopPackageType[] {
  return Object.freeze(WORKSHOP_PACKAGE_TYPES.filter((packageType) => (
    hasWorkshopReviewCapability(actor, packageType)
  )));
}

function projectPublicationStatus(
  rawStatus: unknown,
): WorkshopPublicationStatusDataV1 {
  const status = publicationStatusReadSchema.parse(rawStatus);
  return workshopPublicationStatusDataSchemaV1.parse({
    releasePublicationId: status.releasePublicationId,
    packageId: status.packageId,
    version: status.version,
    status: status.status,
    canRetry: status.canRetry,
    releaseId: status.releaseId,
    attemptCount: status.attemptCount,
    attempts: status.attempts.map((attempt) => ({
      attemptId: attempt.attemptId,
      reason: attempt.reason,
      status: attempt.status,
      createdAt: attempt.createdAt,
      startedAt: attempt.startedAt,
      finishedAt: attempt.finishedAt,
      failure: attempt.failure === null ? null : attempt.failure.data,
    })),
    createdAt: status.createdAt,
    updatedAt: status.updatedAt,
  });
}

type PublicationAdministrationReads = Pick<
  ReturnType<typeof createPublicationAdministrationReads>,
  'readPublicationStatus' | 'listPublicationOperations'
> & Readonly<{
  /** The approvals that started the given publications; a deleted package's are absent. */
  readPublicationApprovals: (
    releasePublicationIds: readonly string[],
  ) => Promise<readonly ReviewPublicationApprovalV1[]>;
}>;

/** Reviewer-authorized publication status and desk tasks over the platform's reads. */
export function createWorkshopPublicationReviewReads(reads: PublicationAdministrationReads) {
  const readWorkshopPublicationStatus = Effect.fn('review.read-workshop-publication-status')(function* (
    actor: WorkshopActor,
    releasePublicationId: string,
  ): Effect.fn.Return<WorkshopPublicationStatusDataV1, unknown> {
    requireWorkshopCapability(actor, 'review_mod');
    const rawStatus = yield* awaitPort(reads.readPublicationStatus(releasePublicationId));
    let status: WorkshopPublicationStatusDataV1;
    try {
      status = projectPublicationStatus(rawStatus);
    } catch (cause) {
      throw publicationError('PUBLICATION_INPUT_INVALID', {
        classification: 'source_integrity', retryable: false,
      }, { cause, phase: 'project_status' });
    }
    requirePublicationReviewAccess(actor, status.packageId);
    return status;
  });

  /**
   * The publications that need a reviewer's attention, each with the work's title and the
   * approval that started it. A task whose package was deleted between the two reads is left out.
   */
  const listWorkshopPublicationOperations = Effect.fn('review.list-workshop-publication-operations')(function* (
    actor: WorkshopActor,
    query: WorkshopPublicationOperationsQuery,
  ): Effect.fn.Return<ReviewPublicationTasksV1, unknown> {
    requireWorkshopCapability(actor, 'review_mod');
    const operations = workshopPublicationOperationsDataSchema.parse(
      (yield* awaitPort(reads.listPublicationOperations({
        allowedPackageTypes: publicationOperationPackageTypes(actor),
        query,
      }))),
    );
    const approvals = new Map((yield* awaitPort(reads.readPublicationApprovals(
      operations.items.map((operation) => operation.releasePublicationId),
    ))).map(({ releasePublicationId, ...approval }) => [releasePublicationId, approval]));
    try {
      return reviewPublicationTasksSchemaV1.parse({
        items: operations.items.flatMap((operation) => {
          const approval = approvals.get(operation.releasePublicationId);
          return approval ? [{ operation, approval }] : [];
        }),
        nextCursor: operations.nextCursor,
      });
    } catch (cause) {
      throw publicationError('PUBLICATION_INPUT_INVALID', {
        classification: 'source_integrity', retryable: false,
      }, { cause });
    }
  });

  return Object.freeze({
    readWorkshopPublicationStatus: promiseFunction(readWorkshopPublicationStatus),
    listWorkshopPublicationOperations: promiseFunction(listWorkshopPublicationOperations),
  });
}
