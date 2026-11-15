'use client';
import useSWR from 'swr';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import type {
  ListWorkshopPrivateObjectCleanupQueryV1,
  ListWorkshopPublicationCleanupQueryV1,
  ListWorkshopScriptReviewReportCleanupQueryV1,
  ListWorkshopUploadCleanupQueryV1,
} from '@daoyuan/workshop-governance/administration/domain';
import type {
  ListWorkshopPublishersQueryV1,
} from '@daoyuan/workshop-governance/identity/domain';
import type {
  ListWorkshopPackageGovernanceQueryV1,
  ListWorkshopPackageReleaseGovernanceQueryV1,
} from '@daoyuan/workshop-governance/moderation/domain';

import {
  getAdministrationCardManifest,
  getAdministrationNavigation,
  getAdministrationPrivateObjectCleanup,
  getAdministrationPublicationCleanup,
  getAdministrationScriptReviewReportCleanup,
  getAdministrationUploadCleanup,
  getAdministrationPackageReleases,
  getAdministrationPackages,
  getAdministrationPublisherDetail,
  getAdministrationPublishers,
  type PublisherAdministrationDetailQueries,
} from './client';
import { administrationDataKeys } from './keys';

/** Shared list hook retains the previous page while its key changes, keeping list and pagination mounted. */
const listOptions = Object.freeze({ keepPreviousData: true });

/** The rail's read; one request serves every page of the frame, revalidated on focus. */
export function useAdministrationNavigation() {
  return useSWR<
    Awaited<ReturnType<typeof getAdministrationNavigation>>,
    WorkshopDataError
  >(
    administrationDataKeys.navigation(),
    () => getAdministrationNavigation(),
  );
}

export function useAdministrationPublishers(
  query: ListWorkshopPublishersQueryV1,
) {
  return useSWR<
    Awaited<ReturnType<typeof getAdministrationPublishers>>,
    WorkshopDataError
  >(
    administrationDataKeys.publishers(query),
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
    administrationDataKeys.publisherDetail(publisherId, queries),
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
    administrationDataKeys.packages(query),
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
    administrationDataKeys.packageReleases(packageRecordId, query),
    () => getAdministrationPackageReleases(packageRecordId, query),
    listOptions,
  );
}

export function useAdministrationCardManifest(coreVersion?: string) {
  return useSWR<
    Awaited<ReturnType<typeof getAdministrationCardManifest>>,
    WorkshopDataError
  >(
    administrationDataKeys.cardManifest(coreVersion),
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
    administrationDataKeys.uploadCleanup(query),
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
    administrationDataKeys.privateObjectCleanup(query),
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
    administrationDataKeys.publicationCleanup(query),
    () => getAdministrationPublicationCleanup(query),
    listOptions,
  );
}

export function useAdministrationScriptReviewReportCleanup(
  query: ListWorkshopScriptReviewReportCleanupQueryV1,
) {
  return useSWR<
    Awaited<ReturnType<typeof getAdministrationScriptReviewReportCleanup>>,
    WorkshopDataError
  >(
    administrationDataKeys.scriptReviewReportCleanup(query),
    () => getAdministrationScriptReviewReportCleanup(query),
    listOptions,
  );
}
