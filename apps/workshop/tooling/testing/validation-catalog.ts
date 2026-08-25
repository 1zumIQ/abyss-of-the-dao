import 'server-only';

import type { TrustedCatalogSnapshotDataV1 } from '@/modules/resolution/domain';
import {
  createWorkshopValidationCatalogPort,
  type WorkshopValidationCatalogPort,
} from '@/modules/validation/server';

export function createStaticWorkshopValidationCatalogPort<Transaction>(
  catalog: TrustedCatalogSnapshotDataV1,
): WorkshopValidationCatalogPort<Transaction> {
  return createWorkshopValidationCatalogPort(() => catalog);
}
