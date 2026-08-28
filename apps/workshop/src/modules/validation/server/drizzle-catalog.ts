import 'server-only';

import {
  createDrizzleWorkshopTrustedPackageCatalogReadPort,
} from '@/modules/resolution/server/drizzle-trusted-package-catalog';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import type { WorkshopValidationCatalogPort } from './catalog';
import { createPublishedWorkshopValidationCatalogPort } from './published-catalog';

export function createDrizzleWorkshopValidationCatalogPort():
  WorkshopValidationCatalogPort<WorkshopDatabaseTransaction> {
  const trustedPackages = createDrizzleWorkshopTrustedPackageCatalogReadPort();
  return createPublishedWorkshopValidationCatalogPort(
    trustedPackages.loadTrustedPackages,
  );
}
