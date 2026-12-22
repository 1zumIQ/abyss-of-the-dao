import 'server-only';

import { trustedCatalogSnapshotCodec, type TrustedCatalogSnapshotDataV2 } from '@daoyuan/domain/resolution/contracts';
import {
  freezeWorkshopValidationCatalog,
  type WorkshopValidationCatalogPort,
} from '@daoyuan/validation/server/catalog';

/** Serves one catalog, freezing a parsed copy so the fixture stays the test's own. */
export function createStaticWorkshopValidationCatalogPort<Transaction>(
  catalog: TrustedCatalogSnapshotDataV2,
): WorkshopValidationCatalogPort<Transaction> {
  const { schemaVersion, currentSchema } = trustedCatalogSnapshotCodec;
  return {
    readCurrent: async () => freezeWorkshopValidationCatalog(currentSchema.parse({ schemaVersion, data: catalog }).data),
  };
}
