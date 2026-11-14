import 'server-only';

import type { TrustedCatalogSnapshotDataV2 } from '@daoyuan/domain/resolution/contracts';
import {
  createWorkshopValidationCatalogPort,
  type WorkshopValidationCatalogPort,
} from '@daoyuan/validation/server/catalog';

export function createStaticWorkshopValidationCatalogPort<Transaction>(
  catalog: TrustedCatalogSnapshotDataV2,
): WorkshopValidationCatalogPort<Transaction> {
  return createWorkshopValidationCatalogPort(() => catalog);
}
