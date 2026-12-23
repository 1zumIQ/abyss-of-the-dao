import 'server-only';

import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { resolveWorkshopDeploymentEnvironment, type WorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import {
  WORKSHOP_ADMINISTRATION_NAVIGATION_COUNT_LIMIT,
  workshopAdministrationNavigationAccess,
  workshopAdministrationNavigationViewSchemaV1,
  type WorkshopAdministrationNavigationViewV1,
} from '@daoyuan/workshop-administration/domain';
import {
  reviewableWorkshopPackageTypes,
  WorkshopIdentityError,
} from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import { hasWorkshopSession } from '@daoyuan/workshop-governance/identity/server/read-only-identity';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  countStalledCleanupIssues,
  type WorkshopStalledCleanupReaders,
} from './cleanup/drizzle-persistence';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

/** The queue counts the rail shows, each reading at most `limit` rows. */
export type WorkshopAdministrationNavigationReaders<Transaction> = Readonly<{
  /** Submissions awaiting review of the given package types, counted by Review. */
  countPendingReviews: (
    transaction: Transaction,
    packageTypes: readonly WorkshopPackageType[],
    limit: number,
  ) => Promise<number>;
  countStalledCleanup: (
    transaction: Transaction,
    environment: WorkshopDeploymentEnvironment,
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
  return function readWorkshopAdministrationNavigation(
    request: Request,
    environment: WorkshopEnvironment = process.env,
  ): Promise<WorkshopAdministrationNavigationViewV1> {
    return runPromise(Effect.gen(function* () {
      const target = resolveWorkshopDeploymentEnvironment(environment);
      const observedAt = now();
      const limit = WORKSHOP_ADMINISTRATION_NAVIGATION_COUNT_LIMIT;
      const outcome = yield* awaitPort(options.identity.withExistingActor(
        request,
        (actor, transaction) => runPromise(Effect.gen(function* () {
          const { access, destinations } = workshopAdministrationNavigationAccess(actor);
          const pendingReviews = destinations.includes('review')
            ? (yield* awaitPort(options.readers.countPendingReviews(
                transaction, reviewableWorkshopPackageTypes(actor), limit,
              )))
            : null;
          const stalledCleanup = destinations.includes('cleanup')
            ? (yield* awaitPort(options.readers.countStalledCleanup(transaction, target, observedAt, limit)))
            : null;
          const failedWikiRuns = destinations.includes('wiki')
            ? (yield* awaitPort(options.readers.countFailedWikiRuns(transaction, observedAt, limit)))
            : null;
          return workshopAdministrationNavigationViewSchemaV1.parse({
            access,
            destinations,
            counts: { pendingReviews, stalledCleanup, failedWikiRuns },
          });
        })),
        environment,
      ));
      if (outcome) return outcome.result;
      if (!(yield* awaitPort(hasWorkshopSession(request, environment)))) {
        throw new WorkshopIdentityError(
          'AUTHENTICATION_REQUIRED',
          'A verified Discord session is required for the Workshop management navigation',
        );
      }
      return {
        access: 'none',
        destinations: [],
        counts: { pendingReviews: null, stalledCleanup: null, failedWikiRuns: null },
      };
    }));
  };
}

/**
 * The Drizzle counts; Review supplies its waiting submissions' count, Script Review and Assets
 * their cleanup reads and Wiki authoring its generation runs' read.
 */
export function createDrizzleWorkshopAdministrationNavigationReaders(
  reviewReaders: Pick<WorkshopAdministrationNavigationReaders<WorkshopDatabaseTransaction>, 'countPendingReviews'>,
  cleanupReaders: WorkshopStalledCleanupReaders,
  wikiReaders: Pick<WorkshopAdministrationNavigationReaders<WorkshopDatabaseTransaction>, 'countFailedWikiRuns'>,
): WorkshopAdministrationNavigationReaders<WorkshopDatabaseTransaction> {
  return Object.freeze({
    countPendingReviews: reviewReaders.countPendingReviews,
    countFailedWikiRuns: wikiReaders.countFailedWikiRuns,
    countStalledCleanup: (transaction, environment, now, limit) => countStalledCleanupIssues(
      cleanupReaders,
      transaction,
      environment,
      now,
      limit,
    ),
  });
}
