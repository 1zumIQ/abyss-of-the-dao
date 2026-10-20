'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/data/messages';


import { useSWRConfig } from 'swr';

import {
  packageReleaseGovernanceRoute,
} from '@/modules/administration/routes';
import { workshopDataInvalidations } from '@/modules/client-data';
import type {
  ListWorkshopPackageReleaseGovernanceQueryV1,
} from '@/modules/moderation/domain';
import { useCursorPages } from '@/modules/shell/ui/use-cursor-pages';

import { AdministrationPage } from '../admin-page';
import { ReleaseGovernance } from '../release-governance';
import { AdministrationDataState } from './AdministrationDataState';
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
      <AdministrationDataState
        loadingDescription={translateCopy("administrationpackagereleasesdata.loadingVersionStatusAndPublicationTimes")}
        loadingTitle={translateCopy("administrationpackagereleasesdata.loadingPublishedVersions")}
        notFoundWhenMissing
        returnTo={returnTo}
        state={state}
      >
        {(releases, actionsDisabled) => (
          <ReleaseGovernance
            actionsDisabled={actionsDisabled}
            onReadModelChanged={() => Promise.all(
              workshopDataInvalidations.administrationPackageReleaseChanged(
                packageRecordId,
                { ...query, cursor: pages.cursors.releases },
              ).map((key) => mutate(key)),
            )}
            pager={pages.pager('releases', {
              nextCursor: releases.nextCursor,
              pending: state.isLoading,
            })}
            releases={releases}
          />
        )}
      </AdministrationDataState>
    </AdministrationPage>
  );
}
