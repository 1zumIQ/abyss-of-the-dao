'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/data/messages';


import { useSWRConfig } from 'swr';

import { packageGovernanceRoute } from '@/modules/administration/routes';
import {
  shouldWithdrawWorkshopData,
  workshopDataInvalidations,
} from '@/modules/client-data';
import type {
  ListWorkshopPackageGovernanceQueryV1,
} from '@/modules/moderation/domain';
import { useCursorPages } from '@/modules/shell/ui/use-cursor-pages';

import { AdministrationPage } from '../admin-page';
import { PackageGovernance } from '../package-governance';
import {
  AdministrationDataFailure,
  AdministrationDataLoading,
  AdministrationStaleData,
} from './AdministrationDataState';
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
      {shouldWithdrawWorkshopData(state.error) ? (
        <AdministrationDataFailure
          error={state.error}
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : state.data ? (
        <AdministrationStaleData
          error={state.error}
          reset={() => { void state.mutate(); }}
        >
          <PackageGovernance
            actionsDisabled={Boolean(state.error)}
            deletion={query.deletion}
            onReadModelChanged={() => Promise.all(
              workshopDataInvalidations.administrationPackageChanged({
                ...query,
                cursor: pages.cursors.packages,
              }).map((key) => mutate(key)),
            )}
            packageType={query.packageType}
            packages={state.data}
            pager={pages.pager('packages', {
              nextCursor: state.data?.nextCursor,
              pending: state.isLoading,
            })}
          />
        </AdministrationStaleData>
      ) : state.error ? (
        <AdministrationDataFailure
          error={state.error}
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : (
        <AdministrationDataLoading
          title={translateCopy("administrationpackagesdata.loadingContentManagement")}
          description={translateCopy("administrationpackagesdata.loadingPublishedContentAndListingStatus")}
        />
      )}
    </AdministrationPage>
  );
}
