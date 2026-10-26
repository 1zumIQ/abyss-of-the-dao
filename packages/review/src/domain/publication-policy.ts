import type { z } from 'zod';

import {
  packageTypeSchemaV1,
} from '@daoyuan/domain/mod-content';
import {
  requireWorkshopReviewCapability,
  type WorkshopActor,
  type WorkshopCapability,
} from '@daoyuan/workshop-governance/identity/domain';

const publicationRetryPackageTypeSchema = packageTypeSchemaV1;

type PublicationRetryPackageType = z.infer<typeof packageTypeSchemaV1>;

/**
 * Applies the same current-role gate to review decisions and publication
 * retries. Banned actors fail through the identity domain's total mutation
 * gate even when they retain an admin or moderator role assignment.
 */
export function requirePublicationRetryCapability(
  actor: WorkshopActor,
  packageType: PublicationRetryPackageType,
): WorkshopCapability {
  const parsedPackageType = publicationRetryPackageTypeSchema.parse(packageType);
  return requireWorkshopReviewCapability(actor, parsedPackageType);
}
