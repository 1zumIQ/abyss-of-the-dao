'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';



import { packageGovernanceRoute } from '@daoyuan/workshop-governance/administration/routes';
import type {
  ListWorkshopPackageGovernanceQueryV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import { useWorkshopDataReload } from '@daoyuan/workshop-client/data';
import { useCursorPages } from '@daoyuan/workshop-client/shell/use-cursor-pages';

import { AdministrationPage } from '../admin-page';
import { useAdministrationSearch } from '../administration-list';
import { PackageGovernance } from '../package-governance';
import { AdministrationDataState } from './AdministrationDataState';
import { useAdministrationPackages } from './hooks';
import { administrationDataInvalidations } from './keys';

export function PackagesData({
  query,
}: Readonly<{ query: ListWorkshopPackageGovernanceQueryV1 }>) {
  const translateCopy = useTranslations(messages);
  const reload = useWorkshopDataReload();
  const pages = useCursorPages({
    initial: { packages: query.cursor },
    hrefFor: (cursors) => packageGovernanceRoute({
      cursor: cursors.packages,
      deletion: query.deletion,
      packageType: query.packageType,
      search: query.search,
    }),
  });
  const search = useAdministrationSearch({
    hrefFor: (text) => packageGovernanceRoute({
      deletion: query.deletion,
      packageType: query.packageType,
      search: text,
    }),
    label: translateCopy("administrationpackagesdata.searchWorks"),
    placeholder: translateCopy("administrationpackagesdata.searchTitlePublisherOrPackageId"),
    value: query.search,
  });
  const state = useAdministrationPackages({ ...query, cursor: pages.cursors.packages });
  const returnTo = packageGovernanceRoute({
    cursor: pages.cursors.packages,
    deletion: query.deletion,
    packageType: query.packageType,
    search: query.search,
  });

  return (
    <AdministrationPage
      lead={translateCopy("administrationpackagesdata.viewAndManagePublishedModsAndDlcUnlistingAnd")}
      search={search}
      section="packages"
      title={translateCopy("administrationpackagesdata.works")}
    >
      <AdministrationDataState
        loadingDescription={translateCopy("administrationpackagesdata.loadingPublishedContentAndListingStatus")}
        loadingTitle={translateCopy("administrationpackagesdata.loadingWorks")}
        returnTo={returnTo}
        stale={{
          subject: translateCopy('administrationstaledata.list'),
          description: translateCopy('administrationstaledata.unlistingIsPaused'),
        }}
        state={state}
      >
        {(packages, actionsDisabled) => (
          <PackageGovernance
            actionsDisabled={actionsDisabled}
            onReadModelChanged={() => reload(
              administrationDataInvalidations.packageChanged({
                ...query,
                cursor: pages.cursors.packages,
              }),
            )}
            packages={packages}
            pager={pages.pager('packages', {
              caption: translateCopy("administrationpackagesdata.newestFirstPerPage", { count: query.limit }),
              nextCursor: packages.nextCursor,
              pending: state.isLoading,
            })}
            query={query}
            search={search}
          />
        )}
      </AdministrationDataState>
    </AdministrationPage>
  );
}
