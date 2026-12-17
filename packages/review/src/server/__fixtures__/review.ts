import {
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV2,
  type TrustedCatalogSnapshotDataV2,
} from '@daoyuan/domain/resolution/contracts';
import {
  storedValidationSnapshotDataSchema,
  type StoredValidationSnapshotData,
  type ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';
import { createValidValidationSnapshot } from '@daoyuan/domain/submission/testing/validation-fixtures';

export {
  createValidValidationDraft as createReviewTestDraft,
  privateAssetSource as reviewPrivateAssetSource,
  validationTestIds as reviewTestIds,
  validWorldbook,
} from '@daoyuan/domain/submission/testing/validation-fixtures';

export function createReviewTestCatalog(): TrustedCatalogSnapshotDataV2 {
  return trustedCatalogSnapshotDataSchemaV2.parse({
    cardManifests: [{
      coreVersion: '5.2.0',
      cardManifestHash: `sha256:${'c'.repeat(64)}`,
      components: [{
        id: 'daoyuan.core',
        required: true,
        dependencies: {},
        conflicts: {},
        entries: [],
      }],
    }],
    packages: [],
  });
}

export function createReviewTestSnapshot(options: Parameters<typeof createValidValidationSnapshot>[0] = {}) {
  const catalog = options.catalog ?? createReviewTestCatalog();
  const snapshot = createValidValidationSnapshot({ ...options, catalog });
  return Object.freeze({ ...snapshot, trustedCatalog: trustedCatalogSnapshotCodec.encode(catalog) });
}

/** The stored form of a Worldbook-only test snapshot. */
export function storedReviewSnapshot(
  snapshot: Readonly<Omit<ValidationSnapshotDataV3, 'trustedCatalog'> & { trustedCatalog: unknown }>,
): StoredValidationSnapshotData {
  return storedValidationSnapshotDataSchema.parse({
    ...snapshot,
    draft: { schemaVersion: 4, data: snapshot.draft.data },
  });
}
