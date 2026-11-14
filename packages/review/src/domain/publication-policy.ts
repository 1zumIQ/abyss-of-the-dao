import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { packageTypeSchemaV1 } from '@daoyuan/domain/mod-content/manifest';
import {
  requireWorkshopReviewCapability,
  type WorkshopActor,
  type WorkshopCapability,
} from '@daoyuan/workshop-governance/identity/domain';

/**
 * Applies the same current-role gate to review decisions and publication
 * retries. Banned actors fail through the identity domain's total mutation
 * gate even when they retain an admin or moderator role assignment.
 */
export function requirePublicationRetryCapability(
  actor: WorkshopActor,
  packageType: WorkshopPackageType,
): WorkshopCapability {
  const parsedPackageType = packageTypeSchemaV1.parse(packageType);
  return requireWorkshopReviewCapability(actor, parsedPackageType);
}
