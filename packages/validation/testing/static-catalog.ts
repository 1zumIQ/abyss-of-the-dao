import 'server-only';

import type { TrustedCatalogSnapshotDataV2 } from '@daoyuan/domain/resolution';
import {
  createWorkshopValidationCatalogPort,
  type WorkshopValidationCatalogPort,
} from '@daoyuan/validation/server';

export function createStaticWorkshopValidationCatalogPort<Transaction>(
  catalog: TrustedCatalogSnapshotDataV2,
): WorkshopValidationCatalogPort<Transaction> {
  return createWorkshopValidationCatalogPort(() => catalog);
}
