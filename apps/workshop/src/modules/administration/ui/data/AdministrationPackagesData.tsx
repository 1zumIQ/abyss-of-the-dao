'use client';

import { useSWRConfig } from 'swr';

import { packageGovernanceRoute } from '@/modules/administration/routes';
import {
  shouldWithdrawWorkshopData,
  workshopDataInvalidations,
} from '@/modules/client-data';
import type {
  ListWorkshopPackageGovernanceQueryV1,
} from '@/modules/moderation/domain';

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
  const { mutate } = useSWRConfig();
  const state = useAdministrationPackages(query);
  const returnTo = packageGovernanceRoute({
    cursor: query.cursor,
    deletion: query.deletion,
    packageType: query.packageType,
  });
  const nextHref = state.data?.nextCursor
    ? packageGovernanceRoute({
        cursor: state.data.nextCursor,
        deletion: query.deletion,
        packageType: query.packageType,
      })
    : null;

  return (
    <AdministrationPage
      lead="查看和管理已发布的 MOD 与 DLC。下架或恢复操作都可以撤销，公开目录会随后同步。"
      section="packages"
      title="内容管理"
    >
      {shouldWithdrawWorkshopData(state.error) ? (
        <AdministrationDataFailure
          error={state.error}
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : state.data ? (
        state.error ? (
          <AdministrationStaleData
            error={state.error}
            reset={() => { void state.mutate(); }}
          >
            <PackageGovernance
              actionsDisabled
              deletion={query.deletion}
              nextHref={nextHref}
              onReadModelChanged={() => Promise.all(
                workshopDataInvalidations.administrationPackageChanged(query)
                  .map((key) => mutate(key)),
              )}
              packageType={query.packageType}
              packages={state.data}
            />
          </AdministrationStaleData>
        ) : (
          <PackageGovernance
            deletion={query.deletion}
            nextHref={nextHref}
            onReadModelChanged={() => Promise.all(
              workshopDataInvalidations.administrationPackageChanged(query)
                .map((key) => mutate(key)),
            )}
            packageType={query.packageType}
            packages={state.data}
          />
        )
      ) : state.error ? (
        <AdministrationDataFailure
          error={state.error}
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : (
        <AdministrationDataLoading
          title="正在读取内容管理…"
          description="正在加载已发布内容与上架状态。"
        />
      )}
    </AdministrationPage>
  );
}
