import 'server-only';

import { asc } from 'drizzle-orm';

import type {
  WorkshopDatabaseExecutor,
  WorkshopDatabaseTransaction,
} from '@daoyuan/database/workshop/contract';
import * as Effect from 'effect/Effect';

import { runServerEffect } from '@daoyuan/monitoring/effect';

import { inTransaction, onDatabase, portStep } from '@daoyuan/effect-kit/ports';
import type { PublishedSigningKeyIdReader } from './published-key-preflight';
import { workshopPackageReleases } from '@daoyuan/database/workshop/schema';

/**
 * Creates a public-only, request-scoped Registry reader. Constructing the
 * closure does not resolve database configuration or open a connection; that
 * work happens only when an enabled GET request invokes the reader.
 */
export function createDrizzlePublishedSigningKeyIdReader(
  execute: WorkshopDatabaseExecutor,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): PublishedSigningKeyIdReader {
  const readKeyIds = Effect.fn('registry.published-signing-key-ids.read')(function* (
    transaction: WorkshopDatabaseTransaction,
    trustDomain: Parameters<PublishedSigningKeyIdReader>[0],
  ) {
    // Deliberately scan every immutable release fact: package visibility or
    // soft deletion must never make a historical artifact's key removable.
    const rows = yield* portStep(() => transaction.selectDistinct({
      signingKeyId: workshopPackageReleases.signingKeyId,
      trustDomain: workshopPackageReleases.trustDomain,
    }).from(workshopPackageReleases).orderBy(
      asc(workshopPackageReleases.signingKeyId),
      asc(workshopPackageReleases.trustDomain),
    ));

    if (rows.some((row) => row.trustDomain !== trustDomain)) {
      return yield* Effect.fail(new Error('Published release trust domain is inconsistent'));
    }

    return rows.map(({ signingKeyId }) => signingKeyId);
  });

  return (trustDomain) => runServerEffect(onDatabase(execute, (database) => inTransaction(
    database,
    (transaction) => readKeyIds(transaction, trustDomain),
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  ), environment));
}
