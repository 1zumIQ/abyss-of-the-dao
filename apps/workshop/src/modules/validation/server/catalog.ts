import 'server-only';

import {
  trustedCatalogSnapshotCodec,
  trustedCatalogSnapshotDataSchemaV1,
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
   *
   * Every call rebuilds the catalog, because `catalogHash` is the signal
   * validation and review use to detect that the catalog changed. A caller that
   * needs the same catalog more than once in one transaction — several
   * identities, hashes, or lineage assertions — reads once and passes the frozen
   * result down instead of reading again.
   */
  readCurrent: (transaction: Transaction) => Promise<FrozenWorkshopValidationCatalog>;
}>;

export type WorkshopTrustedCatalogLoader = (
  transaction: unknown,
) => unknown | Promise<unknown>;

function freezeCatalog(rawCatalog: unknown): FrozenWorkshopValidationCatalog {
  const data = trustedCatalogSnapshotDataSchemaV1.parse(rawCatalog);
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
