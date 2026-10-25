import 'server-only';

import { eq } from 'drizzle-orm';
import { z } from 'zod';

import {
  createDrizzleWorkshopTrustedPackageCatalogReadPort,
} from '@daoyuan/validation/resolution/server/drizzle-trusted-package-catalog';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopTrustedCatalogIdentity } from '@daoyuan/database/workshop/schema';
import { WorkshopValidationError } from '@daoyuan/validation/domain';

import type { FrozenWorkshopValidationCatalog, WorkshopValidationCatalogPort } from './catalog';
import { createPublishedWorkshopValidationCatalogPort } from './published-catalog';

const identitySchema = z.object({ databaseId: z.uuid(), revision: z.bigint().positive() });
const MAX_CACHED_CANONICAL_BYTES = 8 * 1024 * 1024;
// One frozen projection per database binding, at most two bindings and 8 MiB of
// canonical content in total. No TTL: every hit verifies the transaction's identity.
const cachedCatalogs = new Map<string, Readonly<{
  identity: string;
  catalog: FrozenWorkshopValidationCatalog;
}>>();

async function readIdentity(transaction: WorkshopDatabaseTransaction): Promise<string> {
  const [row] = await transaction.select({
    databaseId: workshopTrustedCatalogIdentity.databaseId,
    revision: workshopTrustedCatalogIdentity.revision,
  }).from(workshopTrustedCatalogIdentity)
    .where(eq(workshopTrustedCatalogIdentity.singleton, true));
  const identity = identitySchema.parse(row);
  return `${identity.databaseId}:${identity.revision}`;
}

function cacheCatalog(
  namespace: string,
  identity: string,
  catalog: FrozenWorkshopValidationCatalog,
): void {
  const { canonicalBytes } = catalog;
  if (canonicalBytes > MAX_CACHED_CANONICAL_BYTES) return;
  cachedCatalogs.delete(namespace);
  let cachedCanonicalBytes = [...cachedCatalogs.values()]
    .reduce((total, entry) => total + entry.catalog.canonicalBytes, 0);
  while (cachedCatalogs.size >= 2
    || cachedCanonicalBytes + canonicalBytes > MAX_CACHED_CANONICAL_BYTES) {
    const oldest = cachedCatalogs.keys().next().value;
    if (oldest === undefined) break;
    cachedCanonicalBytes -= cachedCatalogs.get(oldest)!.catalog.canonicalBytes;
    cachedCatalogs.delete(oldest);
  }
  cachedCatalogs.set(namespace, { identity, catalog });
}

/**
 * Names the frozen-catalog cache slot of the configured database binding. The
 * database provider owns it; the transaction's catalog identity completes the key.
 */
export type WorkshopValidationCatalogCacheNamespace = (
  environment: Readonly<Record<string, string | undefined>>,
) => string;

export function createDrizzleWorkshopValidationCatalogPort(
  resolveCacheNamespace: WorkshopValidationCatalogCacheNamespace,
  environment: Readonly<Record<string, string | undefined>> = process.env,
):
  WorkshopValidationCatalogPort<WorkshopDatabaseTransaction> {
  const trustedPackages = createDrizzleWorkshopTrustedPackageCatalogReadPort();
  const publishedCatalog = createPublishedWorkshopValidationCatalogPort(
    trustedPackages.loadTrustedPackages,
  );
  return Object.freeze({
    async readCurrent(transaction) {
      try {
        const namespace = resolveCacheNamespace(environment);
        let identity = await readIdentity(transaction);
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const cached = cachedCatalogs.get(namespace);
          if (cached?.identity === identity) return cached.catalog;

          const catalog = await publishedCatalog.readCurrent(transaction);
          const after = await readIdentity(transaction);
          if (after === identity) {
            cacheCatalog(namespace, identity, catalog);
            return catalog;
          }
          // Read Committed may observe a catalog commit between the five reads.
          // Retry only the changed projection; never cache a mixed generation.
          identity = after;
        }
        throw new WorkshopValidationError('CATALOG_SNAPSHOT_FAILED',
          'The trusted Workshop catalog changed while it was being read');
      } catch (error) {
        if (error instanceof WorkshopValidationError) throw error;
        throw new WorkshopValidationError('CATALOG_SNAPSHOT_FAILED',
          'The current trusted Workshop catalog could not be frozen', { cause: error });
      }
    },
  });
}
