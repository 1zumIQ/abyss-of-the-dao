import 'server-only';

import type { TrustedPackageV1 } from '@daoyuan/domain/resolution';
import {
  createPublishedWorkshopTrustedCatalogLoader,
} from '@daoyuan/validation/resolution/server/published-catalog';

import {
  createWorkshopValidationCatalogPort,
  type WorkshopValidationCatalogPort,
} from './catalog';

type WorkshopTrustedPackageCatalogLoader<Transaction> = (
  transaction: Transaction,
) => Promise<readonly TrustedPackageV1[]>;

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
