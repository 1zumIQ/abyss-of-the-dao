'use client';

import {
  publisherAdministrationListRoute,
} from '@/modules/administration/routes';
import type {
  ListWorkshopPublishersQueryV1,
} from '@/modules/identity/domain';
import { shouldWithdrawWorkshopData } from '@/modules/client-data';

import { AdministrationPage } from '../admin-page';
import { PublisherList } from '../publisher-list';
import {
  AdministrationDataFailure,
  AdministrationDataLoading,
  AdministrationStaleData,
} from './AdministrationDataState';
import { useAdministrationPublishers } from './hooks';

export function AdministrationPublishersData({
  query,
}: Readonly<{ query: ListWorkshopPublishersQueryV1 }>) {
  const state = useAdministrationPublishers(query);
  const returnTo = publisherAdministrationListRoute({
    cursor: query.cursor,
    role: query.role,
    status: query.status,
  });
  const nextHref = state.data?.nextCursor
    ? publisherAdministrationListRoute({
        cursor: state.data.nextCursor,
        role: query.role,
        status: query.status,
      })
    : null;

  return (
    <AdministrationPage
      lead="查看发布者的账号状态、权限、发布记录和操作记录，并根据需要调整。"
      section="publishers"
      title="发布者管理"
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
            <PublisherList
              nextHref={nextHref}
              publishers={state.data}
              role={query.role}
              status={query.status}
            />
          </AdministrationStaleData>
        ) : (
          <PublisherList
            nextHref={nextHref}
            publishers={state.data}
            role={query.role}
            status={query.status}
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
          title="正在读取发布者…"
          description="正在加载当前筛选下的账号与权限摘要。"
        />
      )}
    </AdministrationPage>
  );
}
