import 'server-only';

import { workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';
import {
  hasWorkshopReviewCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';

import {
  publicationError,
} from './publication-error';

/**
 * Stored package IDs are derived from the package type, so they always name
 * one; an ID that names none grants no access.
 */
export function requirePublicationReviewAccess(
  actor: WorkshopActor,
  packageId: string,
): void {
  const packageType = workshopPackageTypeOf(packageId);
  if (packageType !== undefined && hasWorkshopReviewCapability(actor, packageType)) return;

  throw publicationError('PUBLICATION_NOT_FOUND', {
    classification: 'publication_terminated',
    retryable: false,
  });
}
