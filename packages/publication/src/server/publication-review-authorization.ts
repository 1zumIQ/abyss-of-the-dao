import 'server-only';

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
  const packageType = packageId.startsWith('dlc:') ? 'dlc' : 'mod';
  if (hasWorkshopReviewCapability(actor, packageType)) return;

  throw publicationError('PUBLICATION_NOT_FOUND', {
    classification: 'publication_terminated',
    retryable: false,
  });
}
