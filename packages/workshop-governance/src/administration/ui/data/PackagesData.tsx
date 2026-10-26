'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { useSWRConfig } from 'swr';

import { packageGovernanceRoute } from '@daoyuan/workshop-governance/administration/routes';
import type {
  ListWorkshopPackageGovernanceQueryV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import { useCursorPages } from '@daoyuan/workshop-client/shell/use-cursor-pages';

import { AdministrationPage } from '../admin-page';
import { PackageGovernance } from '../package-governance';
import { AdministrationDataState } from './AdministrationDataState';
import { useAdministrationPackages } from './hooks';
import { administrationDataInvalidations } from './keys';

export function PackagesData({
  query,
}: Readonly<{ query: ListWorkshopPackageGovernanceQueryV1 }>) {
  const translateCopy = useTranslations(messages);
  const { mutate } = useSWRConfig();
  const pages = useCursorPages({
    initial: { packages: query.cursor },
    hrefFor: (cursors) => packageGovernanceRoute({
      cursor: cursors.packages,
      deletion: query.deletion,
      packageType: query.packageType,
    }),
  });
  const state = useAdministrationPackages({ ...query, cursor: pages.cursors.packages });
  const returnTo = packageGovernanceRoute({
    cursor: pages.cursors.packages,
    deletion: query.deletion,
    packageType: query.packageType,
  });

  return (
    <AdministrationPage
      lead={translateCopy("administrationpackagesdata.viewAndManagePublishedModsAndDlcUnlistingAnd")}
      section="packages"
      title={translateCopy("administrationpackagesdata.contentManagement")}
    >
      <AdministrationDataState
        loadingDescription={translateCopy("administrationpackagesdata.loadingPublishedContentAndListingStatus")}
        loadingTitle={translateCopy("administrationpackagesdata.loadingContentManagement")}
        returnTo={returnTo}
        state={state}
      >
        {(packages, actionsDisabled) => (
          <PackageGovernance
            actionsDisabled={actionsDisabled}
            deletion={query.deletion}
            onReadModelChanged={() => Promise.all(
              administrationDataInvalidations.packageChanged({
                ...query,
                cursor: pages.cursors.packages,
              }).map((key) => mutate(key)),
            )}
            packageType={query.packageType}
            packages={packages}
            pager={pages.pager('packages', {
              nextCursor: packages.nextCursor,
              pending: state.isLoading,
            })}
          />
        )}
      </AdministrationDataState>
    </AdministrationPage>
  );
}
