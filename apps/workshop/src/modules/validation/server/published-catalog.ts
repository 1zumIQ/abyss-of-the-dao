import 'server-only';

import type { TrustedPackageV2 } from '@/modules/resolution/domain';
import {
  createPublishedWorkshopTrustedCatalogLoader,
} from '@/modules/resolution/server/published-catalog';

import {
  createWorkshopValidationCatalogPort,
  type WorkshopValidationCatalogPort,
} from './catalog';

export type WorkshopTrustedPackageCatalogLoader<Transaction> = (
  transaction: Transaction,
) => Promise<readonly TrustedPackageV2[]>;

/**
 * Composes reviewed, Git-owned CardManifests with the transaction-local release
 * registry. Array order is canonicalized before hashing so database query plans
 * cannot change ValidationSnapshot identity.
 */
export function createPublishedWorkshopValidationCatalogPort<Transaction>(
  loadPackages: WorkshopTrustedPackageCatalogLoader<Transaction>,
): WorkshopValidationCatalogPort<Transaction> {
  return createWorkshopValidationCatalogPort(
    createPublishedWorkshopTrustedCatalogLoader({ loadTrustedPackages: loadPackages }),
  );
}
