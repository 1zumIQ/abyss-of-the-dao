'use client';

import { useSWRConfig } from 'swr';

import {
  publisherAdministrationDetailRoute,
} from '@/modules/administration/routes';
import {
  shouldWithdrawWorkshopData,
  workshopDataInvalidations,
} from '@/modules/client-data';

import { AdministrationPage } from '../admin-page';
import { PublisherDetail } from '../publisher-detail';
import {
  AdministrationDataFailure,
  AdministrationDataLoading,
  AdministrationStaleData,
} from './AdministrationDataState';
import type {
  PublisherAdministrationDetailQueries,
} from './client';
import { useAdministrationPublisherDetail } from './hooks';

function routeQuery(queries: PublisherAdministrationDetailQueries) {
  return {
    punishmentCursorEventId: queries.punishments.cursor?.eventId,
    punishmentCursorOccurredAt: queries.punishments.cursor?.occurredAt,
    releaseCursorPackageId: queries.releases.cursor?.packageId,
    releaseCursorPublishedAt: queries.releases.cursor?.publishedAt,
    releaseCursorVersion: queries.releases.cursor?.version,
    roleCursorEventId: queries.roles.cursor?.eventId,
    roleCursorOccurredAt: queries.roles.cursor?.occurredAt,
  };
}

export function AdministrationPublisherDetailData({
  publisherId,
  queries,
}: Readonly<{
  publisherId: string;
  queries: PublisherAdministrationDetailQueries;
}>) {
  const { mutate } = useSWRConfig();
  const state = useAdministrationPublisherDetail(publisherId, queries);
  const base = routeQuery(queries);
  const returnTo = publisherAdministrationDetailRoute(publisherId, base);
  const data = state.data;
  const nextHrefs = data ? {
    punishments: data.punishments.nextCursor
      ? publisherAdministrationDetailRoute(publisherId, {
          ...base,
          punishmentCursorEventId: data.punishments.nextCursor.eventId,
          punishmentCursorOccurredAt: data.punishments.nextCursor.occurredAt,
        })
      : null,
    releases: data.releases.nextCursor
      ? publisherAdministrationDetailRoute(publisherId, {
          ...base,
          releaseCursorPackageId: data.releases.nextCursor.packageId,
          releaseCursorPublishedAt: data.releases.nextCursor.publishedAt,
          releaseCursorVersion: data.releases.nextCursor.version,
        })
      : null,
    roles: data.roleHistory.nextCursor
      ? publisherAdministrationDetailRoute(publisherId, {
          ...base,
          roleCursorEventId: data.roleHistory.nextCursor.eventId,
          roleCursorOccurredAt: data.roleHistory.nextCursor.occurredAt,
        })
      : null,
  } : null;

  return (
    <AdministrationPage
      lead="每次修改账号状态或权限时，系统都会重新检查当前管理员权限，并确认页面内容没有过期。"
      section="publishers"
      title="发布者详情"
    >
      {shouldWithdrawWorkshopData(state.error) ? (
        <AdministrationDataFailure
          error={state.error}
          notFoundWhenMissing
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : data && nextHrefs ? (
        state.error ? (
          <AdministrationStaleData
            error={state.error}
            reset={() => { void state.mutate(); }}
          >
            <PublisherDetail
              {...data}
              actionsDisabled
              nextHrefs={nextHrefs}
              onReadModelChanged={() => Promise.all(
                workshopDataInvalidations.administrationPublisherChanged(
                  publisherId,
                  queries,
                ).map((key) => mutate(key)),
              )}
            />
          </AdministrationStaleData>
        ) : (
          <PublisherDetail
            {...data}
            nextHrefs={nextHrefs}
            onReadModelChanged={() => Promise.all(
              workshopDataInvalidations.administrationPublisherChanged(
                publisherId,
                queries,
              ).map((key) => mutate(key)),
            )}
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
          title="正在读取发布者详情…"
          description="正在加载账号状态、发布记录与安全操作历史。"
        />
      )}
    </AdministrationPage>
  );
}
