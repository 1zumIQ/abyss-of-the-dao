import 'server-only';

import type { Route } from 'next';

import {
  WORKSHOP_ADMIN_SEARCH_MAX_CHARS,
  isAuthenticWorkshopIdentityError,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  packageGovernanceRoute,
  wikiPackageAdministrationRoute,
} from '@daoyuan/workshop-administration/routes';
import {
  requireWikiContentAdministrationAccess,
} from '@daoyuan/workshop-administration/server/access-policy';
import {
  findWorkshopPackageRecordId,
} from '@daoyuan/workshop-governance/moderation/server/release-governance';

import {
  createPrivateWorkshopPageRequest,
  workshopPageRequestIdentity,
} from '@/app/workshop/_lib/private-page-request';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/**
 * Where the Wiki entries address that named a work by its package ID leads now: the work's Wiki
 * entries tab, addressed by its record ID. The record ID is resolved only after access is granted;
 * without access, or without a published work, the Works list searched for the package ID says
 * which, with its refusal or its empty result.
 */
export function legacyWikiPackageDestination(packageId: string): Promise<Route> {
  return runPromise(Effect.gen(function* () {
    const request = yield* portStep(() => createPrivateWorkshopPageRequest(
      `/workshop/admin/wiki/packages/${encodeURIComponent(packageId)}`,
    ));
    const destination = yield* Effect.gen(function* () {
      yield* portStep(() => requireWikiContentAdministrationAccess(request, workshopPageRequestIdentity));
      const outcome = yield* portStep(() => workshopPageRequestIdentity.withReadOnlyActor(
        request,
        (actor, transaction) => findWorkshopPackageRecordId(actor, transaction, packageId),
      ));
      return outcome?.result ? wikiPackageAdministrationRoute(outcome.result) : null;
    }).pipe(
      // Without access the Works list search answers instead, with its own refusal.
      Effect.catchIf(isAuthenticWorkshopIdentityError, () => Effect.succeed(null)),
    );
    if (destination !== null) return destination;
    return packageGovernanceRoute(
      packageId.length <= WORKSHOP_ADMIN_SEARCH_MAX_CHARS ? { search: packageId } : {},
    );
  }));
}
