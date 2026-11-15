import 'server-only';

import { and, eq, inArray, isNull } from 'drizzle-orm';

import { WORKSHOP_PACKAGE_TYPES, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopSubmissions,
} from '@daoyuan/database/workshop/schema';
import { resolveWorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import {
  WORKSHOP_ADMINISTRATION_NAVIGATION_COUNT_LIMIT,
  workshopAdministrationNavigationAccess,
  workshopAdministrationNavigationViewSchemaV1,
  type WorkshopAdministrationNavigationViewV1,
} from '@daoyuan/workshop-governance/administration/domain';
import {
  hasWorkshopReviewCapability,
  WorkshopIdentityError,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';

import {
  countStalledCleanupIssues,
  type WorkshopScriptReviewReportCleanupCollaborators,
} from './cleanup/drizzle-persistence';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

/** The queue counts the rail shows, each reading at most `limit` rows. */
export type WorkshopAdministrationNavigationReaders<Transaction> = Readonly<{
  /** Submissions awaiting review of the given package types. */
  countPendingReviews: (
    transaction: Transaction,
    packageTypes: readonly WorkshopPackageType[],
    limit: number,
  ) => Promise<number>;
  countStalledCleanup: (
    transaction: Transaction,
    environment: 'preview' | 'production',
    now: Date,
    limit: number,
  ) => Promise<number>;
  /** Wiki generation runs that ended with failures nobody has retried. */
  countFailedWikiRuns: (transaction: Transaction, now: Date, limit: number) => Promise<number>;
}>;

/**
 * Reads the viewer's management rail: the destinations their capabilities open and the counts of
 * the queues among them. It accepts the embedded session too, because the Review desk renders the
 * same rail inside Tavern.
 */
export function createWorkshopAdministrationNavigationRead<Transaction>(options: Readonly<{
  identity: Pick<WorkshopRequestIdentity<Transaction>, 'withExistingActor'>;
  readers: WorkshopAdministrationNavigationReaders<Transaction>;
  now?: () => Date;
}>) {
  const now = options.now ?? (() => new Date());
  return async function readWorkshopAdministrationNavigation(
    request: Request,
    environment: WorkshopEnvironment = process.env,
  ): Promise<WorkshopAdministrationNavigationViewV1> {
    const target = resolveWorkshopDeploymentEnvironment(environment);
    const observedAt = now();
    const limit = WORKSHOP_ADMINISTRATION_NAVIGATION_COUNT_LIMIT;
    const outcome = await options.identity.withExistingActor(
      request,
      async (actor, transaction) => {
        const { access, destinations } = workshopAdministrationNavigationAccess(actor);
        const reviewedTypes = WORKSHOP_PACKAGE_TYPES.filter((packageType) => (
          hasWorkshopReviewCapability(actor, packageType)
        ));
        const pendingReviews = destinations.includes('review')
          ? await options.readers.countPendingReviews(transaction, reviewedTypes, limit)
          : null;
        const stalledCleanup = destinations.includes('cleanup')
          ? await options.readers.countStalledCleanup(transaction, target, observedAt, limit)
          : null;
        const failedWikiRuns = destinations.includes('wiki')
          ? await options.readers.countFailedWikiRuns(transaction, observedAt, limit)
          : null;
        return workshopAdministrationNavigationViewSchemaV1.parse({
          access,
          destinations,
          counts: { pendingReviews, stalledCleanup, failedWikiRuns },
        });
      },
      environment,
    );
    if (!outcome) {
      throw new WorkshopIdentityError(
        'AUTHENTICATION_REQUIRED',
        'A verified Discord session is required for the Workshop management navigation',
      );
    }
    return outcome.result;
  };
}

/**
 * Counts the Review desk's queue with the predicate its list uses: a live package's submission whose
 * version workflow awaits review.
 */
async function countPendingReviews(
  transaction: WorkshopDatabaseTransaction,
  packageTypes: readonly WorkshopPackageType[],
  limit: number,
): Promise<number> {
  if (packageTypes.length === 0) return 0;
  const rows = await transaction.select({ id: workshopSubmissions.submissionId })
    .from(workshopSubmissions)
    .innerJoin(
      workshopPackages,
      eq(workshopPackages.packageRecordId, workshopSubmissions.packageRecordId),
    )
    .innerJoin(
      workshopPackageVersionWorkflows,
      and(
        eq(workshopPackageVersionWorkflows.workItemId, workshopSubmissions.workItemId),
        eq(workshopPackageVersionWorkflows.packageRecordId, workshopSubmissions.packageRecordId),
      ),
    )
    .where(and(
      isNull(workshopPackages.deletedAt),
      eq(workshopPackageVersionWorkflows.status, 'awaiting_review'),
      inArray(workshopPackages.type, [...packageTypes]),
    ))
    .limit(limit);
  return rows.length;
}

/**
 * The Drizzle counts; Script Review supplies its report cleanup ledger's read and Wiki authoring
 * its generation runs' read.
 */
export function createDrizzleWorkshopAdministrationNavigationReaders(
  scriptReviewReaders: Pick<
    WorkshopScriptReviewReportCleanupCollaborators,
    'listOverdueScriptReviewReportCleanupPackages'
  >,
  wikiReaders: Pick<WorkshopAdministrationNavigationReaders<WorkshopDatabaseTransaction>, 'countFailedWikiRuns'>,
): WorkshopAdministrationNavigationReaders<WorkshopDatabaseTransaction> {
  return Object.freeze({
    countPendingReviews,
    countFailedWikiRuns: wikiReaders.countFailedWikiRuns,
    countStalledCleanup: (transaction, environment, now, limit) => countStalledCleanupIssues(
      scriptReviewReaders,
      transaction,
      environment,
      now,
      limit,
    ),
  });
}
