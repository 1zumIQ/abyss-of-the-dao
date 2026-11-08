import 'server-only';

import { eq } from 'drizzle-orm';

import {
  createDrizzleWorkshopTrustedPackageCatalogReadPort,
} from '@daoyuan/validation/resolution/server/drizzle-trusted-package-catalog';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopTrustedCatalogIdentity } from '@daoyuan/database/workshop/schema';
import type { TrustedPackageV2 } from '@daoyuan/domain/resolution/contracts';
import { WorkshopValidationError } from '@daoyuan/validation/domain';

import type { FrozenWorkshopValidationCatalog, WorkshopValidationCatalogPort } from './catalog';
import { createPublishedWorkshopValidationCatalogPort } from './published-catalog';

const MAX_CACHED_CANONICAL_BYTES = 8 * 1024 * 1024;
// One frozen projection per database binding, at most two bindings and 8 MiB of
// canonical content in total. No TTL: every hit verifies the transaction's identity.
const cachedCatalogs = new Map<string, Readonly<{
  identity: string;
  catalog: FrozenWorkshopValidationCatalog;
}>>();

async function readIdentity(transaction: WorkshopDatabaseTransaction): Promise<string> {
  const [identity] = await transaction.select({
    databaseId: workshopTrustedCatalogIdentity.databaseId,
    revision: workshopTrustedCatalogIdentity.revision,
  }).from(workshopTrustedCatalogIdentity)
    .where(eq(workshopTrustedCatalogIdentity.singleton, true));
  if (!identity) throw new Error('The trusted Workshop catalog identity is unavailable');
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
    const [oldest, entry] = cachedCatalogs.entries().next().value!;
    cachedCanonicalBytes -= entry.catalog.canonicalBytes;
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
    async (packages: readonly TrustedPackageV2[]) => packages,
  );
  return Object.freeze({
    async readCurrent(transaction) {
      try {
        const namespace = resolveCacheNamespace(environment);
        const identity = await readIdentity(transaction);
        const cached = cachedCatalogs.get(namespace);
        if (cached?.identity === identity) return cached.catalog;

        const snapshot = await trustedPackages.loadSnapshot(transaction);
        const catalog = await publishedCatalog.readCurrent(snapshot.packages);
        cacheCatalog(namespace, snapshot.identity, catalog);
        return catalog;
      } catch (error) {
        if (error instanceof WorkshopValidationError) throw error;
        throw new WorkshopValidationError('CATALOG_SNAPSHOT_FAILED',
          'The current trusted Workshop catalog could not be frozen', { cause: error });
      }
    },
  });
}
