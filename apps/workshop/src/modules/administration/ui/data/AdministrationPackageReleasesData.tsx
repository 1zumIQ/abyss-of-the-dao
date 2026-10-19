'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/data/messages';


import { useSWRConfig } from 'swr';

import {
  packageReleaseGovernanceRoute,
} from '@/modules/administration/routes';
import {
  shouldWithdrawWorkshopData,
  workshopDataInvalidations,
} from '@/modules/client-data';
import type {
  ListWorkshopPackageReleaseGovernanceQueryV1,
} from '@/modules/moderation/domain';
import { useCursorPages } from '@/modules/shell/ui/use-cursor-pages';

import { AdministrationPage } from '../admin-page';
import { ReleaseGovernance } from '../release-governance';
import {
  AdministrationDataFailure,
  AdministrationDataLoading,
  AdministrationStaleData,
} from './AdministrationDataState';
import { useAdministrationPackageReleases } from './hooks';

export function AdministrationPackageReleasesData({
  packageRecordId,
  query,
}: Readonly<{
  packageRecordId: string;
  query: ListWorkshopPackageReleaseGovernanceQueryV1;
}>) {
  const translateCopy = useTranslations(messages);
  const { mutate } = useSWRConfig();
  const pages = useCursorPages({
    initial: { releases: query.cursor },
    hrefFor: (cursors) => packageReleaseGovernanceRoute(packageRecordId, {
      cursor: cursors.releases,
    }),
  });
  const state = useAdministrationPackageReleases(packageRecordId, {
    ...query,
    cursor: pages.cursors.releases,
  });
  const returnTo = packageReleaseGovernanceRoute(packageRecordId, {
    cursor: pages.cursors.releases,
  });

  return (
    <AdministrationPage
      lead={translateCopy("administrationpackagereleasesdata.setVisibilityForEachPublishedVersionVersionFilesStay")}
      section="packages"
      title={translateCopy("administrationpackagereleasesdata.versionManagement")}
    >
      {shouldWithdrawWorkshopData(state.error) ? (
        <AdministrationDataFailure
          error={state.error}
          notFoundWhenMissing
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : state.data ? (
        <AdministrationStaleData
          error={state.error}
          reset={() => { void state.mutate(); }}
        >
          <ReleaseGovernance
            actionsDisabled={Boolean(state.error)}
            onReadModelChanged={() => Promise.all(
              workshopDataInvalidations.administrationPackageReleaseChanged(
                packageRecordId,
                { ...query, cursor: pages.cursors.releases },
              ).map((key) => mutate(key)),
            )}
            pager={pages.pager('releases', {
              nextCursor: state.data?.nextCursor,
              pending: state.isLoading,
            })}
            releases={state.data}
          />
        </AdministrationStaleData>
      ) : state.error ? (
        <AdministrationDataFailure
          error={state.error}
          notFoundWhenMissing
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : (
        <AdministrationDataLoading
          title={translateCopy("administrationpackagereleasesdata.loadingPublishedVersions")}
          description={translateCopy("administrationpackagereleasesdata.loadingVersionStatusAndPublicationTimes")}
        />
      )}
    </AdministrationPage>
  );
}
