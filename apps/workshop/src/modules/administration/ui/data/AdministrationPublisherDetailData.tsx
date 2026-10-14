'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/data/messages';


import { useSWRConfig } from 'swr';

import {
  publisherAdministrationDetailRoute,
} from '@/modules/administration/routes';
import {
  shouldWithdrawWorkshopData,
  workshopDataInvalidations,
} from '@/modules/client-data';
import { useCursorPages } from '@/modules/shell/ui/use-cursor-pages';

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

function detailRouteQuery(cursors: Readonly<{
  punishments: PublisherAdministrationDetailQueries['punishments']['cursor'];
  releases: PublisherAdministrationDetailQueries['releases']['cursor'];
  roles: PublisherAdministrationDetailQueries['roles']['cursor'];
}>) {
  return {
    punishmentCursorEventId: cursors.punishments?.eventId,
    punishmentCursorOccurredAt: cursors.punishments?.occurredAt,
    releaseCursorPackageId: cursors.releases?.packageId,
    releaseCursorPublishedAt: cursors.releases?.publishedAt,
    releaseCursorVersion: cursors.releases?.version,
    roleCursorEventId: cursors.roles?.eventId,
    roleCursorOccurredAt: cursors.roles?.occurredAt,
  };
}

export function AdministrationPublisherDetailData({
  publisherId,
  queries,
}: Readonly<{
  publisherId: string;
  queries: PublisherAdministrationDetailQueries;
}>) {
  const translateCopy = useTranslations(messages);
  const { mutate } = useSWRConfig();
  const pages = useCursorPages({
    initial: {
      punishments: queries.punishments.cursor ?? null,
      releases: queries.releases.cursor ?? null,
      roles: queries.roles.cursor ?? null,
    },
    hrefFor: (cursors) => publisherAdministrationDetailRoute(
      publisherId,
      detailRouteQuery(cursors),
    ),
  });
  const currentQueries: PublisherAdministrationDetailQueries = {
    punishments: { ...queries.punishments, cursor: pages.cursors.punishments },
    releases: { ...queries.releases, cursor: pages.cursors.releases },
    roles: { ...queries.roles, cursor: pages.cursors.roles },
  };
  const state = useAdministrationPublisherDetail(publisherId, currentQueries);
  const returnTo = publisherAdministrationDetailRoute(
    publisherId,
    detailRouteQuery(pages.cursors),
  );
  const data = state.data;
  const pagers = data ? {
    punishments: pages.pager('punishments', {
      nextCursor: data.punishments.nextCursor,
      pending: state.isLoading,
    }),
    releases: pages.pager('releases', {
      nextCursor: data.releases.nextCursor,
      pending: state.isLoading,
    }),
    roles: pages.pager('roles', {
      nextCursor: data.roleHistory.nextCursor,
      pending: state.isLoading,
    }),
  } : null;

  return (
    <AdministrationPage
      lead={translateCopy("administrationpublisherdetaildata.eachAccountOrPermissionChangeRechecksCurrentAdministratorPermissions")}
      section="publishers"
      title={translateCopy("administrationpublisherdetaildata.publisherDetails")}
    >
      {shouldWithdrawWorkshopData(state.error) ? (
        <AdministrationDataFailure
          error={state.error}
          notFoundWhenMissing
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : data && pagers ? (
        <AdministrationStaleData
          error={state.error}
          reset={() => { void state.mutate(); }}
        >
          <PublisherDetail
            {...data}
            actionsDisabled={Boolean(state.error)}
            onReadModelChanged={() => Promise.all(
              workshopDataInvalidations.administrationPublisherChanged(
                publisherId,
                currentQueries,
              ).map((key) => mutate(key)),
            )}
            pagers={pagers}
          />
        </AdministrationStaleData>
      ) : state.error ? (
        <AdministrationDataFailure
          error={state.error}
          notFoundWhenMissing
          reset={() => { void state.mutate(); }}
          returnTo={returnTo}
        />
      ) : (
        <AdministrationDataLoading
          title={translateCopy("administrationpublisherdetaildata.loadingPublisherDetails")}
          description={translateCopy("administrationpublisherdetaildata.loadingAccountStateReleasesAndSecurityActionHistory")}
        />
      )}
    </AdministrationPage>
  );
}
