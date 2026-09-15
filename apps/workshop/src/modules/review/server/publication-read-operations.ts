import 'server-only';

import { z } from 'zod';
import { packageVersionSchema } from '@/modules/content/domain';
import {
  hasWorkshopReviewCapability,
  requireWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import {
  WORKSHOP_PUBLICATION_STATUS_MAX_ATTEMPTS,
  packageReleaseIdSchema,
  publicationAttemptDataSchemaV1,
  publicationPackageIdSchema,
  releasePublicationIdSchema,
  releasePublicationStatusSchema,
  workshopPublicationOperationsDataSchema,
  workshopPublicationStatusDataSchemaV1,
  type WorkshopPublicationOperationsData,
  type WorkshopPublicationOperationsQuery,
  type WorkshopPublicationStatusDataV1,
} from '@/modules/publication/domain';
import {
  getWorkshopPublicationAdministrationService,
} from '@/modules/publication/server/administration-runtime';
import { publicationError } from '@/modules/publication/server/publication-error';

const publicationStatusReadSchema = z.object({
  releasePublicationId: releasePublicationIdSchema,
  packageId: publicationPackageIdSchema,
  version: packageVersionSchema,
  status: releasePublicationStatusSchema,
  executable: z.boolean(),
  retryAvailableAt: z.iso.datetime({ offset: true }).nullable(),
  releaseId: packageReleaseIdSchema.nullable(),
  attemptCount: z.number().int().nonnegative().safe(),
  attempts: z.array(publicationAttemptDataSchemaV1)
    .max(WORKSHOP_PUBLICATION_STATUS_MAX_ATTEMPTS),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
});

export function requirePublicationReviewCapability(
  actor: WorkshopActor,
  packageId: string,
): void {
  const packageType = packageId.startsWith('dlc:') ? 'dlc' : 'mod';
  if (hasWorkshopReviewCapability(actor, packageType)) return;
  throw publicationError('PUBLICATION_NOT_FOUND', {
    classification: 'publication_terminated',
    retryable: false,
  });
}

function publicationOperationPackageTypes(
  actor: WorkshopActor,
): readonly ('dlc' | 'mod')[] {
  return Object.freeze([
    ...(hasWorkshopReviewCapability(actor, 'dlc') ? ['dlc' as const] : []),
    ...(hasWorkshopReviewCapability(actor, 'mod') ? ['mod' as const] : []),
  ]);
}

export function projectPublicationStatus(
  rawStatus: unknown,
): WorkshopPublicationStatusDataV1 {
  const status = publicationStatusReadSchema.parse(rawStatus);
  return workshopPublicationStatusDataSchemaV1.parse({
    releasePublicationId: status.releasePublicationId,
    packageId: status.packageId,
    version: status.version,
    status: status.status,
    canRetry: status.executable,
    retryAvailableAt: status.retryAvailableAt,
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

export async function readWorkshopPublicationStatus(
  actor: WorkshopActor,
  releasePublicationId: string,
): Promise<WorkshopPublicationStatusDataV1> {
  requireWorkshopCapability(actor, 'review_mod');
  const rawStatus = await getWorkshopPublicationAdministrationService()
    .readPublicationStatus(releasePublicationId);
  let status: WorkshopPublicationStatusDataV1;
  try {
    status = projectPublicationStatus(rawStatus);
  } catch (cause) {
    throw publicationError('PUBLICATION_INPUT_INVALID', {
      classification: 'source_integrity', retryable: false,
    }, { cause, phase: 'project_status' });
  }
  requirePublicationReviewCapability(actor, status.packageId);
  return status;
}

export async function listWorkshopPublicationOperations(
  actor: WorkshopActor,
  query: WorkshopPublicationOperationsQuery,
): Promise<WorkshopPublicationOperationsData> {
  requireWorkshopCapability(actor, 'review_mod');
  return workshopPublicationOperationsDataSchema.parse(
    await getWorkshopPublicationAdministrationService().listPublicationOperations({
      allowedPackageTypes: publicationOperationPackageTypes(actor),
      query,
    }),
  );
}
