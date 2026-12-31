'use client';
import useSWR from 'swr';

import { shouldWithdrawWorkshopData, useWorkshopDataReload, WorkshopDataError } from '@daoyuan/workshop-client/data';
import type {
  ListWorkshopPrivateObjectCleanupQueryV1,
  ListWorkshopPublicationCleanupQueryV1,
  ListWorkshopScriptReviewReportCleanupQueryV1,
  ListWorkshopUploadCleanupQueryV1,
} from '@daoyuan/workshop-administration/domain';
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
  getAdministrationPublisher,
  getAdministrationPublisherWorks,
  getAdministrationPunishments,
  getAdministrationRoleHistory,
  getAdministrationPublishers,
  type PublisherAdministrationDetailQueries,
} from './client';
import { administrationDataKeys } from './keys';

/** Shared list hook retains the previous page while its key changes, keeping list and pagination mounted. */
const listOptions = Object.freeze({ keepPreviousData: true });
const packagesAccessDeniedError = new WorkshopDataError('http-status', 'The current account cannot govern published packages', 403);

/** The rail's read; one request serves every page of the frame, revalidated on focus. */
export function useAdministrationNavigation() {
  const { data, error, mutate } = useSWR<
    Awaited<ReturnType<typeof getAdministrationNavigation>>,
    WorkshopDataError
  >(
    administrationDataKeys.navigation(),
    () => getAdministrationNavigation(),
  );
  return { data: shouldWithdrawWorkshopData(error) ? undefined : data, error, mutate };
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
  const reload = useWorkshopDataReload();
  const keys = administrationDataKeys.publisherDetail(publisherId, queries);
  const account = useSWR(keys.account, () => getAdministrationPublisher(publisherId));
  const punishments = useSWR(keys.punishments, () => getAdministrationPunishments(publisherId, queries.punishments), listOptions);
  const roles = useSWR(keys.roles, () => getAdministrationRoleHistory(publisherId, queries.roles), listOptions);
  const works = useSWR(keys.works, () => getAdministrationPublisherWorks(publisherId, queries.works), listOptions);
  const reads = [account, punishments, roles, works];
  // Any refusal withdraws the whole record, even if an unrelated lane also failed.
  const errors = reads.map((read): unknown => read.error);
  return {
    data: account.data && punishments.data && roles.data && works.data
      ? { publisher: account.data, punishments: punishments.data, roleHistory: roles.data, works: works.data }
      : undefined,
    error: errors.find(shouldWithdrawWorkshopData) ?? errors.find(Boolean),
    mutate: () => Promise.all(reads.filter((read) => read.error).map((read) => read.mutate())),
    reloadAccount: () => reload([keys.account, keys.roles, keys.punishments]),
    reloadWorks: () => reload([keys.works]),
    pending: { punishments: punishments.isLoading, roles: roles.isLoading, works: works.isLoading },
  };
}

export function useAdministrationPackages(
  query: ListWorkshopPackageGovernanceQueryV1,
) {
  const navigation = useAdministrationNavigation();
  const canRead = Boolean(navigation.data?.destinations.includes('packages'));
  const packages = useSWR<
    Awaited<ReturnType<typeof getAdministrationPackages>>,
    WorkshopDataError
  >(
    canRead ? administrationDataKeys.packages(query) : null,
    () => getAdministrationPackages(query),
    listOptions,
  );
  if (canRead) return packages;
  return {
    data: undefined,
    error: navigation.data ? packagesAccessDeniedError : navigation.error,
    isLoading: !navigation.data && !navigation.error,
    mutate: navigation.mutate,
  };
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
