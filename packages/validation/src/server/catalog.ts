import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import type { CanonicalJsonTexts } from '@daoyuan/schema/canonical-json';
import 'server-only';

import {
  trustedCatalogSnapshotCodec,
  type TrustedCatalogSnapshotDataV2,
} from '@daoyuan/domain/resolution/contracts';
import { WorkshopValidationError } from '@daoyuan/validation/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import { deepFreeze } from '@daoyuan/schema/deep-freeze';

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

/**
 * Freezes current catalog data with its identity. `known` holds the canonical
 * texts of frozen parts kept from an earlier catalog; every other part is
 * serialized here.
 */
export function freezeWorkshopValidationCatalog(
  data: TrustedCatalogSnapshotDataV2,
  known?: CanonicalJsonTexts,
): FrozenWorkshopValidationCatalog {
  const envelope = { schemaVersion: trustedCatalogSnapshotCodec.schemaVersion, data };
  const encoded = canonicalJsonIdentity(envelope, known);
  return deepFreeze({
    envelope,
    catalogHash: encoded.sha256,
    canonicalBytes: encoded.payloadBytes,
  });
}

/** Creates a strict, deterministic adapter around a platform-owned catalog loader. */
export function createWorkshopValidationCatalogPort<Transaction>(
  load: (transaction: Transaction) => unknown | Promise<unknown>,
): WorkshopValidationCatalogPort<Transaction> {
  return createWorkshopValidationCatalogPortFromTrustedCatalog((transaction) => runPromise(
    portStep(() => load(transaction)).pipe(Effect.map((data) => trustedCatalogSnapshotCodec.currentSchema.parse({
      schemaVersion: trustedCatalogSnapshotCodec.schemaVersion,
      data,
    }).data)),
  ));
}

/** Uses the parsed result of the published catalog composition boundary. */
export function createWorkshopValidationCatalogPortFromTrustedCatalog<Transaction>(
  load: (transaction: Transaction) => TrustedCatalogSnapshotDataV2 | Promise<TrustedCatalogSnapshotDataV2>,
): WorkshopValidationCatalogPort<Transaction> {
  return Object.freeze({
    readCurrent: promiseFunction((transaction: Transaction) => portStep(() => load(transaction)).pipe(
      Effect.map((data) => freezeWorkshopValidationCatalog(data)),
      Effect.catchDefect(Effect.fail),
      Effect.mapError((error) => error instanceof WorkshopValidationError
        ? error
        : new WorkshopValidationError(
            'CATALOG_SNAPSHOT_FAILED',
            'The current trusted Workshop catalog could not be frozen',
            { cause: error },
          )),
    )),
  });
}
