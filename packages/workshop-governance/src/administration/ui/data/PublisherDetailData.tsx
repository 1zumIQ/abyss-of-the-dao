'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';



import {
  publisherAdministrationDetailRoute,
  publisherAdministrationListRoute,
} from '@daoyuan/workshop-governance/administration/routes';
import { useWorkshopDataReload } from '@daoyuan/workshop-client/data';
import { useCursorPages } from '@daoyuan/workshop-client/shell/use-cursor-pages';

import { AdministrationPage } from '../admin-page';
import { PublisherDetail } from '../publisher-detail';
import { AdministrationDataState } from './AdministrationDataState';
import type {
  PublisherAdministrationDetailQueries,
} from './client';
import { useAdministrationPublisherDetail } from './hooks';
import { administrationDataInvalidations } from './keys';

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

export function PublisherDetailData({
  publisherId,
  queries,
}: Readonly<{
  publisherId: string;
  queries: PublisherAdministrationDetailQueries;
}>) {
  const translateCopy = useTranslations(messages);
  const reload = useWorkshopDataReload();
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

  return (
    <AdministrationPage
      lead={translateCopy("administrationpublisherdetaildata.eachAccountOrPermissionChangeRechecksCurrentAdministratorPermissions")}
      section="publishers"
      title={translateCopy("administrationpublisherdetaildata.publisherDetails")}
    >
      <AdministrationDataState
        loadingDescription={translateCopy("administrationpublisherdetaildata.loadingAccountStateReleasesAndSecurityActionHistory")}
        loadingTitle={translateCopy("administrationpublisherdetaildata.loadingPublisherDetails")}
        missing={{
          title: translateCopy('administrationmissing.publisherTitle'),
          requested: publisherId,
          back: {
            href: publisherAdministrationListRoute(),
            label: translateCopy('administrationmissing.backToPublishers'),
          },
        }}
        returnTo={returnTo}
        state={state}
      >
        {(data, actionsDisabled) => (
          <PublisherDetail
            {...data}
            actionsDisabled={actionsDisabled}
            onReadModelChanged={() => reload(
              administrationDataInvalidations.publisherChanged(
                publisherId,
                currentQueries,
              ),
            )}
            pagers={{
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
            }}
          />
        )}
      </AdministrationDataState>
    </AdministrationPage>
  );
}
