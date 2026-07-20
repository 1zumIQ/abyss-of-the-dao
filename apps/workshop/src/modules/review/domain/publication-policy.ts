import { z } from 'zod';

import {
  requireWorkshopCapability,
  type WorkshopActor,
  type WorkshopCapability,
} from '@/modules/identity/domain';

export const publicationRetryPackageTypeSchema = z.enum(['dlc', 'mod']);

export type PublicationRetryPackageType = z.infer<
  typeof publicationRetryPackageTypeSchema
>;

const RETRY_CAPABILITY_BY_PACKAGE_TYPE = Object.freeze({
  dlc: 'manage_dlc',
  mod: 'review_mod',
} as const satisfies Record<PublicationRetryPackageType, WorkshopCapability>);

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
  const capability = RETRY_CAPABILITY_BY_PACKAGE_TYPE[parsedPackageType];
  requireWorkshopCapability(actor, capability);
  return capability;
}
