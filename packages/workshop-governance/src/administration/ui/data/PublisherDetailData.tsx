'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';



import {
  publisherAdministrationDetailRoute,
  publisherAdministrationListRoute,
} from '@daoyuan/workshop-governance/administration/routes';
import { shouldWithdrawWorkshopData, useWorkshopDataReload } from '@daoyuan/workshop-client/data';
import { useCursorPages } from '@daoyuan/workshop-client/shell/use-cursor-pages';

import { AdministrationPage } from '../admin-page';
import { PublisherDetail } from '../publisher-detail';
import { AdministrationDataState, isAdministrationRecordMissing } from './AdministrationDataState';
import type {
  PublisherAdministrationDetailQueries,
} from './client';
import { useAdministrationPublisherDetail } from './hooks';
import { administrationDataInvalidations } from './keys';

function detailRouteQuery(cursors: Readonly<{
  punishments: PublisherAdministrationDetailQueries['punishments']['cursor'];
  roles: PublisherAdministrationDetailQueries['roles']['cursor'];
  works: PublisherAdministrationDetailQueries['works']['cursor'];
}>) {
  return {
    punishmentCursorEventId: cursors.punishments?.eventId,
    punishmentCursorOccurredAt: cursors.punishments?.occurredAt,
    roleCursorEventId: cursors.roles?.eventId,
    roleCursorOccurredAt: cursors.roles?.occurredAt,
    workCursorLastPublishedAt: cursors.works?.lastPublishedAt,
    workCursorPackageId: cursors.works?.packageId,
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
      roles: queries.roles.cursor ?? null,
      works: queries.works.cursor ?? null,
    },
    hrefFor: (cursors) => publisherAdministrationDetailRoute(
      publisherId,
      detailRouteQuery(cursors),
    ),
  });
  const currentQueries: PublisherAdministrationDetailQueries = {
    punishments: { ...queries.punishments, cursor: pages.cursors.punishments },
    roles: { ...queries.roles, cursor: pages.cursors.roles },
    works: { ...queries.works, cursor: pages.cursors.works },
  };
  const state = useAdministrationPublisherDetail(publisherId, currentQueries);
  const returnTo = publisherAdministrationDetailRoute(
    publisherId,
    detailRouteQuery(pages.cursors),
  );

  // The loaded account heads its own page, as AdministrationDataState shows it; until then, and in
  // place of a failure, the page head names the section.
  const account = state.data !== undefined && !shouldWithdrawWorkshopData(state.error)
    ? state.data.publisher
    : undefined;

  return (
    <AdministrationPage
      entityHead={account !== undefined || isAdministrationRecordMissing(state.error)}
      lead={translateCopy("administrationpublisherdetaildata.eachAccountOrPermissionChangeRechecksCurrentAdministratorPermissions")}
      section="publishers"
      title={account?.displayName ?? translateCopy("administrationpublisherdetaildata.publisherDetails")}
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
            list: translateCopy('administrationmissing.publishers'),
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
              roles: pages.pager('roles', {
                nextCursor: data.roleHistory.nextCursor,
                pending: state.isLoading,
              }),
              works: pages.pager('works', {
                nextCursor: data.works.nextCursor,
                pending: state.isLoading,
              }),
            }}
          />
        )}
      </AdministrationDataState>
    </AdministrationPage>
  );
}
