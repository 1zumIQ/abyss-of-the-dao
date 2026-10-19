'use client';
import useSWR from 'swr';

import {
  workshopDataKeys,
  WorkshopDataError,
} from '@/modules/client-data';
import type {
  ListWorkshopPrivateObjectCleanupQueryV1,
  ListWorkshopPublicationCleanupQueryV1,
  ListWorkshopUploadCleanupQueryV1,
} from '@/modules/administration/domain';
import type {
  ListWorkshopPublishersQueryV1,
} from '@/modules/identity/domain';
import type {
  ListWorkshopPackageGovernanceQueryV1,
  ListWorkshopPackageReleaseGovernanceQueryV1,
} from '@/modules/moderation/domain';

import {
  getAdministrationCardManifest,
  getAdministrationPrivateObjectCleanup,
  getAdministrationPublicationCleanup,
  getAdministrationUploadCleanup,
  getAdministrationPackageReleases,
  getAdministrationPackages,
  getAdministrationPublisherDetail,
  getAdministrationPublishers,
  type PublisherAdministrationDetailQueries,
} from './client';

/** Shared list hook retains the previous page while its key changes, keeping list and pagination mounted. */
const listOptions = Object.freeze({ keepPreviousData: true });

export function useAdministrationPublishers(
  query: ListWorkshopPublishersQueryV1,
) {
  return useSWR<
    Awaited<ReturnType<typeof getAdministrationPublishers>>,
    WorkshopDataError
  >(
    workshopDataKeys.administrationPublishers(query),
    () => getAdministrationPublishers(query),
    listOptions,
  );
}

export function useAdministrationPublisherDetail(
  publisherId: string,
  queries: PublisherAdministrationDetailQueries,
) {
  return useSWR<
    Awaited<ReturnType<typeof getAdministrationPublisherDetail>>,
    WorkshopDataError
  >(
    workshopDataKeys.administrationPublisherDetail(publisherId, queries),
    () => getAdministrationPublisherDetail(publisherId, queries),
    listOptions,
  );
}

export function useAdministrationPackages(
  query: ListWorkshopPackageGovernanceQueryV1,
) {
  return useSWR<
    Awaited<ReturnType<typeof getAdministrationPackages>>,
    WorkshopDataError
  >(
    workshopDataKeys.administrationPackages(query),
    () => getAdministrationPackages(query),
    listOptions,
  );
}

export function useAdministrationPackageReleases(
  packageRecordId: string,
  query: ListWorkshopPackageReleaseGovernanceQueryV1,
) {
  return useSWR<
    Awaited<ReturnType<typeof getAdministrationPackageReleases>>,
    WorkshopDataError
  >(
    workshopDataKeys.administrationPackageReleases(packageRecordId, query),
    () => getAdministrationPackageReleases(packageRecordId, query),
    listOptions,
  );
}

export function useAdministrationCardManifest(coreVersion?: string) {
  return useSWR<
    Awaited<ReturnType<typeof getAdministrationCardManifest>>,
    WorkshopDataError
  >(
    workshopDataKeys.administrationCardManifest(coreVersion),
    () => getAdministrationCardManifest(coreVersion),
  );
}

export function useAdministrationUploadCleanup(
  query: ListWorkshopUploadCleanupQueryV1,
) {
  return useSWR<
    Awaited<ReturnType<typeof getAdministrationUploadCleanup>>,
    WorkshopDataError
  >(
    workshopDataKeys.administrationUploadCleanup(query),
    () => getAdministrationUploadCleanup(query),
    listOptions,
  );
}

export function useAdministrationPrivateObjectCleanup(
  query: ListWorkshopPrivateObjectCleanupQueryV1,
) {
  return useSWR<
    Awaited<ReturnType<typeof getAdministrationPrivateObjectCleanup>>,
    WorkshopDataError
  >(
    workshopDataKeys.administrationPrivateObjectCleanup(query),
    () => getAdministrationPrivateObjectCleanup(query),
    listOptions,
  );
}

export function useAdministrationPublicationCleanup(
  query: ListWorkshopPublicationCleanupQueryV1,
) {
  return useSWR<
    Awaited<ReturnType<typeof getAdministrationPublicationCleanup>>,
    WorkshopDataError
  >(
    workshopDataKeys.administrationPublicationCleanup(query),
    () => getAdministrationPublicationCleanup(query),
    listOptions,
  );
}
