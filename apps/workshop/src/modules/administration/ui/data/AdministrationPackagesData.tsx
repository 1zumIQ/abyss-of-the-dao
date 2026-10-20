'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/data/messages';


import { useSWRConfig } from 'swr';

import { packageGovernanceRoute } from '@/modules/administration/routes';
import { workshopDataInvalidations } from '@/modules/client-data';
import type {
  ListWorkshopPackageGovernanceQueryV1,
} from '@/modules/moderation/domain';
import { useCursorPages } from '@/modules/shell/ui/use-cursor-pages';

import { AdministrationPage } from '../admin-page';
import { PackageGovernance } from '../package-governance';
import { AdministrationDataState } from './AdministrationDataState';
import { useAdministrationPackages } from './hooks';

export function AdministrationPackagesData({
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
              workshopDataInvalidations.administrationPackageChanged({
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
