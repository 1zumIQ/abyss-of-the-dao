import 'server-only';

import {
  trustedCatalogSnapshotCodec,
  type TrustedCatalogSnapshotDataV2,
} from '@daoyuan/domain/resolution/contracts';
import { WorkshopValidationError } from '@daoyuan/validation/domain';

import { deepFreeze } from './deep-freeze';
import { sha256CanonicalJson } from './canonical';

export type FrozenWorkshopValidationCatalog = Readonly<{
  envelope: ReturnType<typeof trustedCatalogSnapshotCodec.encode>;
  catalogHash: string;
  canonicalBytes: number;
}>;

export type WorkshopValidationCatalogPort<Transaction> = Readonly<{
  /**
   * Reads the complete current trusted catalog. Transaction-aware providers can
   * derive package releases from the same database snapshot as the mutation;
   * code-owned CardManifest providers may safely ignore the transaction.
   *
   * Providers may reuse a frozen catalog only after checking its current source
   * identity in this transaction. `catalogHash` remains the content identity
   * validation and review use to detect meaningful catalog changes.
   * The provider owns schema validation, canonical hashing and freezing;
   * callers borrow this validated value without repeating those whole-tree gates.
   */
  readCurrent: (transaction: Transaction) => Promise<FrozenWorkshopValidationCatalog>;
}>;

function freezeEnvelope(
  envelope: ReturnType<typeof trustedCatalogSnapshotCodec.encode>,
): FrozenWorkshopValidationCatalog {
  const encoded = sha256CanonicalJson(envelope);
  return deepFreeze({
    envelope,
    catalogHash: encoded.sha256,
    canonicalBytes: Buffer.byteLength(encoded.canonicalJson, 'utf8'),
  });
}

/** Creates a strict, deterministic adapter around a platform-owned catalog loader. */
export function createWorkshopValidationCatalogPort<Transaction>(
  load: (transaction: Transaction) => unknown | Promise<unknown>,
): WorkshopValidationCatalogPort<Transaction> {
  return createWorkshopValidationCatalogPortFromTrustedCatalog(async (transaction) => (
    trustedCatalogSnapshotCodec.currentSchema.parse({
      schemaVersion: trustedCatalogSnapshotCodec.schemaVersion,
      data: await load(transaction),
    }).data
  ));
}

/** Uses the parsed result of the published catalog composition boundary. */
export function createWorkshopValidationCatalogPortFromTrustedCatalog<Transaction>(
  load: (transaction: Transaction) => TrustedCatalogSnapshotDataV2 | Promise<TrustedCatalogSnapshotDataV2>,
): WorkshopValidationCatalogPort<Transaction> {
  return Object.freeze({
    async readCurrent(transaction) {
      try {
        return freezeEnvelope({
          schemaVersion: trustedCatalogSnapshotCodec.schemaVersion,
          data: await load(transaction),
        });
      } catch (error) {
        if (error instanceof WorkshopValidationError) throw error;
        throw new WorkshopValidationError(
          'CATALOG_SNAPSHOT_FAILED',
          'The current trusted Workshop catalog could not be frozen',
          { cause: error },
        );
      }
    },
  });
}
