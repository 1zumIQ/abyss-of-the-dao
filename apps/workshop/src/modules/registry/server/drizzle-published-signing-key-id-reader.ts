import 'server-only';

import { asc } from 'drizzle-orm';

import type { PublishedSigningKeyIdReader } from '@/modules/registry/server/published-key-preflight';
import { workshopPackageReleases } from '@daoyuan/database/workshop/schema';
import { withWorkshopDb } from '@/platform/database';

/**
 * Creates a public-only, request-scoped Registry reader. Constructing the
 * closure does not resolve database configuration or open a connection; that
 * work happens only when an enabled GET request invokes the reader.
 */
export function createDrizzlePublishedSigningKeyIdReader(
  environment: Readonly<Record<string, string | undefined>> = process.env,
): PublishedSigningKeyIdReader {
  return async (trustDomain) => withWorkshopDb(
    (database) => database.transaction(async (transaction) => {
      // Deliberately scan every immutable release fact: package visibility or
      // soft deletion must never make a historical artifact's key removable.
      const rows = await transaction.selectDistinct({
        signingKeyId: workshopPackageReleases.signingKeyId,
        trustDomain: workshopPackageReleases.trustDomain,
      }).from(workshopPackageReleases).orderBy(
        asc(workshopPackageReleases.signingKeyId),
        asc(workshopPackageReleases.trustDomain),
      );

      if (rows.some((row) => row.trustDomain !== trustDomain)) {
        throw new Error('Published release trust domain is inconsistent');
      }

      return rows.map(({ signingKeyId }) => signingKeyId);
    }, {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    }),
    environment,
  );
}
