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
          title="正在读取内容管理…"
          description="正在加载已发布内容与上架状态。"
        />
      )}
    </AdministrationPage>
  );
}
