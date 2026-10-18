import 'server-only';

import {
  decodeTrustedCatalogSnapshotData,
  trustedCatalogSnapshotCodec,
  type TrustedCatalogSnapshotDataV1,
  type TrustedCatalogSnapshotDataV2,
} from '@/modules/resolution/domain';
import { WorkshopValidationError } from '@/modules/validation/domain';

import { cloneAndDeepFreeze } from './deep-freeze';
import { sha256CanonicalJson } from './canonical';

export type FrozenWorkshopValidationCatalog = Readonly<{
  envelope: ReturnType<typeof trustedCatalogSnapshotCodec.encode>;
  catalogHash: string;
}>;

export type WorkshopValidationCatalogPort<Transaction> = Readonly<{
  /**
   * Reads the complete current trusted catalog. Transaction-aware providers can
   * derive package releases from the same database snapshot as the mutation;
   * code-owned CardManifest providers may safely ignore the transaction.
   */
  readCurrent: (transaction: Transaction) => Promise<FrozenWorkshopValidationCatalog>;
}>;

export type WorkshopTrustedCatalogLoader = (
  transaction: unknown,
) => unknown | Promise<unknown>;

function freezeCatalog(rawCatalog: unknown): FrozenWorkshopValidationCatalog {
  const data = decodeTrustedCatalogSnapshotData(rawCatalog);
  const envelope = trustedCatalogSnapshotCodec.encode(data);
  return cloneAndDeepFreeze({
    envelope,
    catalogHash: sha256CanonicalJson(envelope).sha256,
  });
}
/** Creates a strict, deterministic adapter around a platform-owned catalog loader. */
export function createWorkshopValidationCatalogPort<Transaction>(
  load: (transaction: Transaction) => unknown | Promise<unknown>,
): WorkshopValidationCatalogPort<Transaction> {
  return Object.freeze({
    async readCurrent(transaction) {
      try {
        return freezeCatalog(await load(transaction));
      } catch (error) {
        if (error instanceof WorkshopValidationError) throw error;
        throw new WorkshopValidationError(
          'CATALOG_SNAPSHOT_FAILED',
          'The current trusted Workshop catalog could not be frozen',
        );
      }
    },
  });
}

/** Useful for tests and code-owned immutable providers. */
export function createStaticWorkshopValidationCatalogPort<Transaction>(
  catalog: TrustedCatalogSnapshotDataV1 | TrustedCatalogSnapshotDataV2,
): WorkshopValidationCatalogPort<Transaction> {
  const frozen = freezeCatalog(catalog);
  return Object.freeze({ readCurrent: async () => frozen });
}

/**
 * Runtime composition must supply the reviewed CardManifest/release catalog.
 * Failing explicitly is safer than validating every Draft against partial or
 * invented platform facts.
 */
export function createUnavailableWorkshopValidationCatalogPort<Transaction>():
WorkshopValidationCatalogPort<Transaction> {
  return Object.freeze({
    async readCurrent() {
      throw new WorkshopValidationError(
        'CATALOG_SNAPSHOT_FAILED',
        'The trusted Workshop catalog provider is not configured',
      );
    },
  });
}
