import 'server-only';

import { workshopDymodPackageType } from '@daoyuan/domain/dymod/identity-contracts';
import {
  hasWorkshopReviewCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';

import {
  publicationError,
} from './publication-error';

export function requirePublicationReviewAccess(
  actor: WorkshopActor,
  packageId: string,
): void {
  const packageType = workshopDymodPackageType(packageId);
  if (packageType !== null && hasWorkshopReviewCapability(actor, packageType)) return;

  throw publicationError('PUBLICATION_NOT_FOUND', {
    classification: 'publication_terminated',
    retryable: false,
  });
}
