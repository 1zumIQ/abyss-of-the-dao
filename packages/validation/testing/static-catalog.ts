import 'server-only';

import { trustedCatalogSnapshotCodec, type TrustedCatalogSnapshotDataV2 } from '@daoyuan/domain/resolution/contracts';
import type { StoredValidationSnapshotData } from '@daoyuan/domain/submission/validation-snapshot';
import { encodeValidationSnapshot } from '@daoyuan/validation/server/canonical';
import {
  freezeWorkshopValidationCatalog,
  type WorkshopValidationCatalogPort,
} from '@daoyuan/validation/server/catalog';

/** Freezes a parsed copy of one catalog, so the fixture stays the test's own. */
export function freezeStaticWorkshopValidationCatalog(catalog: TrustedCatalogSnapshotDataV2) {
  const { schemaVersion, currentSchema } = trustedCatalogSnapshotCodec;
  return freezeWorkshopValidationCatalog(currentSchema.parse({ schemaVersion, data: catalog }).data);
}

/** Serves one catalog. */
export function createStaticWorkshopValidationCatalogPort<Transaction>(
  catalog: TrustedCatalogSnapshotDataV2,
): WorkshopValidationCatalogPort<Transaction> {
  return { readCurrent: async () => freezeStaticWorkshopValidationCatalog(catalog) };
}

/** Encodes a snapshot fixture with the catalog it embeds. */
export function encodeValidationSnapshotFixture(snapshot: StoredValidationSnapshotData) {
  const { trustedCatalog, catalogHash: _derived, ...facts } = snapshot;
  return encodeValidationSnapshot(
    facts,
    freezeStaticWorkshopValidationCatalog(trustedCatalogSnapshotCodec.decode(trustedCatalog).data),
  );
}
