import 'server-only';

import { headers } from 'next/headers';

import { WorkshopIdentityError } from '@/modules/identity/domain';
import type {
  ListWorkshopPackageReleaseGovernanceQueryV1,
  WorkshopPackageReleaseGovernanceReadModelV1,
} from '@/modules/moderation/domain';
import {
  getWorkshopPackageReleaseReadRequestService,
} from '@/modules/moderation/server';

import { privateWorkshopPageLoader } from '../../_lib/private-page-loader';
import {
  AdministrationPageAccessError,
  requirePrimaryAdministrationSession,
} from './page-data';

async function createPageRequest(): Promise<Request> {
  const incoming = await headers();
  const requestHeaders = new Headers();
  const cookie = incoming.get('cookie');
  if (cookie) requestHeaders.set('cookie', cookie);
  return new Request('http://workshop.internal/workshop/admin/packages/releases', {
    headers: requestHeaders,
    cache: 'no-store',
  });
}

export const readPackageReleaseGovernancePage = privateWorkshopPageLoader(async (
  packageRecordId: string,
  query: ListWorkshopPackageReleaseGovernanceQueryV1,
): Promise<WorkshopPackageReleaseGovernanceReadModelV1 | null> => {
  const request = await createPageRequest();
  try {
    await requirePrimaryAdministrationSession(request);
    return await getWorkshopPackageReleaseReadRequestService()
      .readPackageReleases(
        request,
        packageRecordId,
        query,
      );
  } catch (error) {
    if (error instanceof WorkshopIdentityError) {
      if (error.code === 'AUTHENTICATION_REQUIRED') {
        throw new AdministrationPageAccessError('authentication');
      }
      if (error.code === 'FORBIDDEN' || error.code === 'PROFILE_BANNED') {
        throw new AdministrationPageAccessError('not_found');
      }
    }
    throw error;
  }
});
