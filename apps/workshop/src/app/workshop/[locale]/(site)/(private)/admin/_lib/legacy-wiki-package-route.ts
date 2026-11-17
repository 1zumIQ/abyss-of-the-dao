import 'server-only';

import type { Route } from 'next';

import {
  WORKSHOP_ADMIN_SEARCH_MAX_CHARS,
  isAuthenticWorkshopIdentityError,
} from '@daoyuan/workshop-governance/identity/domain';
import {
  packageGovernanceRoute,
  wikiPackageAdministrationRoute,
} from '@daoyuan/workshop-governance/administration/routes';
import {
  requireWikiContentAdministrationAccess,
} from '@daoyuan/workshop-governance/administration/server/access-policy';
import {
  findWorkshopPackageRecordId,
} from '@daoyuan/workshop-governance/moderation/server/release-governance';

import {
  createPrivateWorkshopPageRequest,
  workshopPageRequestIdentity,
} from '@/app/workshop/_lib/private-page-request';

/**
 * Where the Wiki entries address that named a work by its package ID leads now: the work's Wiki
 * entries tab, addressed by its record ID. The record ID is resolved only after access is granted;
 * without access, or without a published work, the Works list searched for the package ID says
 * which, with its refusal or its empty result.
 */
export async function legacyWikiPackageDestination(packageId: string): Promise<Route> {
  const request = await createPrivateWorkshopPageRequest(
    `/workshop/admin/wiki/packages/${encodeURIComponent(packageId)}`,
  );
  try {
    await requireWikiContentAdministrationAccess(request, workshopPageRequestIdentity);
    const outcome = await workshopPageRequestIdentity.withReadOnlyActor(
      request,
      (actor, transaction) => findWorkshopPackageRecordId(actor, transaction, packageId),
    );
    if (outcome?.result) return wikiPackageAdministrationRoute(outcome.result);
  } catch (error) {
    if (!isAuthenticWorkshopIdentityError(error)) throw error;
  }
  return packageGovernanceRoute(
    packageId.length <= WORKSHOP_ADMIN_SEARCH_MAX_CHARS ? { search: packageId } : {},
  );
}
