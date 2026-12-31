'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';



import { packageGovernanceRoute } from '@daoyuan/workshop-administration/routes';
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
import { administrationDataKeys } from './keys';

export function PackagesData({
  query,
}: Readonly<{ query: ListWorkshopPackageGovernanceQueryV1 }>) {
  const translateCopy = useTranslations(messages);
  const reload = useWorkshopDataReload();
  const pages = useCursorPages({
    initial: { packages: query.cursor },
    hrefFor: (cursors) => packageGovernanceRoute({ ...query, cursor: cursors.packages }),
  });
  const search = useAdministrationSearch({
    hrefFor: (text) => packageGovernanceRoute({ ...query, cursor: null, search: text }),
    label: translateCopy("administrationpackagesdata.searchWorks"),
    placeholder: translateCopy("administrationpackagesdata.searchTitlePublisherOrPackageId"),
    value: query.search,
  });
  const current = { ...query, cursor: pages.cursors.packages };
  const state = useAdministrationPackages(current);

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
        returnTo={packageGovernanceRoute(current)}
        stale={{
          subject: translateCopy('administrationstaledata.list'),
          description: translateCopy('administrationstaledata.unlistingIsPaused'),
        }}
        state={state}
      >
        {(packages, actionsDisabled) => (
          <PackageGovernance
            actionsDisabled={actionsDisabled}
            onReadModelChanged={() => reload([administrationDataKeys.packages(current)])}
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
