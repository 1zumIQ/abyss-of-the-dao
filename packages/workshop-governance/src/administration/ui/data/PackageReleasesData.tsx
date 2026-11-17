'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';



import {
  packageGovernanceRoute,
  packageReleaseGovernanceRoute,
} from '@daoyuan/workshop-governance/administration/routes';
import type {
  ListWorkshopPackageReleaseGovernanceQueryV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import { shouldWithdrawWorkshopData, useWorkshopDataReload } from '@daoyuan/workshop-client/data';
import { useCursorPages } from '@daoyuan/workshop-client/shell/use-cursor-pages';

import { AdministrationPage } from '../admin-page';
import { ReleaseGovernance } from '../release-governance';
import { AdministrationDataState, isAdministrationRecordMissing } from './AdministrationDataState';
import { useAdministrationPackageReleases } from './hooks';
import { administrationDataInvalidations } from './keys';

export function PackageReleasesData({
  packageRecordId,
  query,
}: Readonly<{
  packageRecordId: string;
  query: ListWorkshopPackageReleaseGovernanceQueryV1;
}>) {
  const translateCopy = useTranslations(messages);
  const reload = useWorkshopDataReload();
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
  // The loaded work heads its own page, as AdministrationDataState shows it; until then, and in
  // place of a failure, the page head names the section.
  const work = state.data !== undefined && !shouldWithdrawWorkshopData(state.error)
    ? state.data.package
    : undefined;

  return (
    <AdministrationPage
      entityHead={work !== undefined || isAdministrationRecordMissing(state.error)}
      lead={translateCopy("administrationpackagereleasesdata.setVisibilityForEachPublishedVersionVersionFilesStay")}
      section="packages"
      title={work?.title ?? translateCopy("administrationpackagereleasesdata.versionManagement")}
    >
      <AdministrationDataState
        loadingDescription={translateCopy("administrationpackagereleasesdata.loadingVersionStatusAndPublicationTimes")}
        loadingTitle={translateCopy("administrationpackagereleasesdata.loadingPublishedVersions")}
        missing={{
          title: translateCopy('administrationmissing.workTitle'),
          requested: packageRecordId,
          back: {
            href: packageGovernanceRoute(),
            label: translateCopy('administrationmissing.backToWorks'),
            list: translateCopy('administrationmissing.works'),
          },
        }}
        returnTo={returnTo}
        state={state}
      >
        {(releases, actionsDisabled) => (
          <ReleaseGovernance
            actionsDisabled={actionsDisabled}
            onReadModelChanged={() => reload(
              administrationDataInvalidations.packageReleaseChanged(
                packageRecordId,
                { ...query, cursor: pages.cursors.releases },
              ),
            )}
            pager={pages.pager('releases', {
              caption: translateCopy("administrationpackagesdata.newestFirstPerPage", { count: query.limit }),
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
