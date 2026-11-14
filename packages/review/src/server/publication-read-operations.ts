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
  type WorkshopPublicationOperationsData,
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
>;

/** Reviewer-authorized publication status and operations over the platform's reads. */
export function createWorkshopPublicationReviewReads(reads: PublicationAdministrationReads) {
  async function readWorkshopPublicationStatus(
    actor: WorkshopActor,
    releasePublicationId: string,
  ): Promise<WorkshopPublicationStatusDataV1> {
    requireWorkshopCapability(actor, 'review_mod');
    const rawStatus = await reads.readPublicationStatus(releasePublicationId);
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
  }

  async function listWorkshopPublicationOperations(
    actor: WorkshopActor,
    query: WorkshopPublicationOperationsQuery,
  ): Promise<WorkshopPublicationOperationsData> {
    requireWorkshopCapability(actor, 'review_mod');
    return workshopPublicationOperationsDataSchema.parse(
      await reads.listPublicationOperations({
        allowedPackageTypes: publicationOperationPackageTypes(actor),
        query,
      }),
    );
  }

  return Object.freeze({ readWorkshopPublicationStatus, listWorkshopPublicationOperations });
}
