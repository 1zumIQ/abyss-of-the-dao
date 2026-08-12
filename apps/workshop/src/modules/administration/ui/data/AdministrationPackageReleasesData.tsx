'use client';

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
  const { mutate } = useSWRConfig();
  const state = useAdministrationPackageReleases(packageRecordId, query);
  const returnTo = packageReleaseGovernanceRoute(packageRecordId, {
    cursor: query.cursor,
  });
  const nextHref = state.data?.nextCursor
    ? packageReleaseGovernanceRoute(packageRecordId, {
        cursor: state.data.nextCursor,
      })
    : null;

  return (
    <AdministrationPage
      lead="单独设置各个正式版本是否公开。版本文件不会被修改，状态变化会记录并同步到公开目录。"
      section="packages"
      title="版本管理"
    >
      {shouldWithdrawWorkshopData(state.error) ? (
        <AdministrationDataFailure
          error={state.error}
          notFoundWhenMissing
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : state.data ? (
        state.error ? (
          <AdministrationStaleData
            error={state.error}
            reset={() => { void state.mutate(); }}
          >
            <ReleaseGovernance
              actionsDisabled
              nextHref={nextHref}
              onReadModelChanged={() => Promise.all(
                workshopDataInvalidations.administrationPackageReleaseChanged(
                  packageRecordId,
                  query,
                ).map((key) => mutate(key)),
              )}
              releases={state.data}
            />
          </AdministrationStaleData>
        ) : (
          <ReleaseGovernance
            nextHref={nextHref}
            onReadModelChanged={() => Promise.all(
              workshopDataInvalidations.administrationPackageReleaseChanged(
                packageRecordId,
                query,
              ).map((key) => mutate(key)),
            )}
            releases={state.data}
          />
        )
      ) : state.error ? (
        <AdministrationDataFailure
          error={state.error}
          notFoundWhenMissing
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : (
        <AdministrationDataLoading
          title="正在读取正式版本…"
          description="正在加载版本状态与发布时间。"
        />
      )}
    </AdministrationPage>
  );
}
