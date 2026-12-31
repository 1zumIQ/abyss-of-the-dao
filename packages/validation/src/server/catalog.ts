import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import { CanonicalJsonTexts } from '@daoyuan/schema/canonical-json';
import 'server-only';

import {
  trustedCatalogSnapshotCodec,
  type TrustedCatalogSnapshotDataV2,
} from '@daoyuan/domain/resolution/contracts';

import { deepFreeze } from '@daoyuan/schema/deep-freeze';

export type FrozenWorkshopValidationCatalog = Readonly<{
  envelope: ReturnType<typeof trustedCatalogSnapshotCodec.encode>;
  catalogHash: string;
  canonicalBytes: number;
  /** Canonical texts of the envelope's recorded parts, for writers that embed the envelope. */
  texts: CanonicalJsonTexts;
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

/**
 * Freezes current catalog data with its identity. `texts` holds the canonical
 * texts of parts recorded before; every other part is serialized here.
 */
export function freezeWorkshopValidationCatalog(
  data: TrustedCatalogSnapshotDataV2,
  texts: CanonicalJsonTexts = new CanonicalJsonTexts(),
): FrozenWorkshopValidationCatalog {
  const envelope = deepFreeze({ schemaVersion: trustedCatalogSnapshotCodec.schemaVersion, data });
  const encoded = canonicalJsonIdentity(envelope, texts);
  return Object.freeze({
    envelope,
    catalogHash: encoded.sha256,
    canonicalBytes: encoded.payloadBytes,
    texts,
  });
}
