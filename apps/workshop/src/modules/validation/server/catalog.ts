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
   * A port reads the catalog at most once per transaction: repeated calls with
   * the same transaction reuse the first frozen result, and concurrent calls
   * share one read. That guarantee is per port instance, so a caller that wants
   * it must hold one port and pass the same transaction — minting a new port per
   * call keeps each read independent.
   *
   * The memo never spans transactions. `catalogHash` tells validation and review
   * whether the catalog changed, so a cache keyed on anything longer-lived than
   * the transaction would hide real changes.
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

function isCacheableTransaction(transaction: unknown): transaction is object {
  return typeof transaction === 'object' && transaction !== null;
}

/** Creates a strict, deterministic adapter around a platform-owned catalog loader. */
export function createWorkshopValidationCatalogPort<Transaction>(
  load: (transaction: Transaction) => unknown | Promise<unknown>,
): WorkshopValidationCatalogPort<Transaction> {
  const frozenByTransaction = new WeakMap<
    object,
    Promise<FrozenWorkshopValidationCatalog>
  >();

  function readFrozenCatalog(
    transaction: Transaction,
  ): Promise<FrozenWorkshopValidationCatalog> {
    const cached = isCacheableTransaction(transaction)
      ? frozenByTransaction.get(transaction)
      : undefined;
    if (cached) return cached;
    const pending = Promise.resolve(load(transaction)).then(freezeCatalog);
    if (!isCacheableTransaction(transaction)) return pending;
    frozenByTransaction.set(transaction, pending);
    // A failed read must not be frozen for the rest of the transaction: a
    // transient provider error would otherwise be replayed to every later caller.
    void pending.catch(() => {
      if (frozenByTransaction.get(transaction) === pending) {
        frozenByTransaction.delete(transaction);
      }
    });
    return pending;
  }

  return Object.freeze({
    async readCurrent(transaction) {
      try {
        return await readFrozenCatalog(transaction);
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
