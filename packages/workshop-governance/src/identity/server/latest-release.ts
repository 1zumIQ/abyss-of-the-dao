import 'server-only';

import { timestampMilliseconds, type WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopPackageReleases, workshopPackages } from '@daoyuan/database/workshop/schema';
import { desc, eq, sql } from 'drizzle-orm';

/** Every administration page names a work by the release this order puts first. */
export const LATEST_RELEASE_ORDER = Object.freeze([
  desc(workshopPackageReleases.publishedAt),
  desc(workshopPackageReleases.releaseId),
] as const);

/**
 * The most recently published release of the enclosing query's work. The window
 * counts every release of the work before the limit keeps the latest.
 */
export function latestReleaseOfPackage(transaction: WorkshopDatabaseTransaction) {
  return transaction.select({
    version: workshopPackageReleases.version,
    displayName: workshopPackageReleases.displayName,
    publishedAt: timestampMilliseconds(workshopPackageReleases.publishedAt).as('latest_published_at'),
    releaseCount: sql<number>`(count(*) over ())::integer`.as('release_count'),
  }).from(workshopPackageReleases).where(
    eq(workshopPackageReleases.packageRecordId, workshopPackages.packageRecordId),
  ).orderBy(...LATEST_RELEASE_ORDER).limit(1).as('latest_release');
}
