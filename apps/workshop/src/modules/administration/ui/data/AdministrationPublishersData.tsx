'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/data/messages';


import {
  publisherAdministrationListRoute,
} from '@/modules/administration/routes';
import type {
  ListWorkshopPublishersQueryV1,
} from '@/modules/identity/domain';
import { shouldWithdrawWorkshopData } from '@/modules/client-data';
import { useCursorPages } from '@/modules/shell/ui/use-cursor-pages';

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
  const translateCopy = useTranslations(messages);
  const pages = useCursorPages({
    initial: { publishers: query.cursor },
    hrefFor: (cursors) => publisherAdministrationListRoute({
      cursor: cursors.publishers,
      role: query.role,
      status: query.status,
    }),
  });
  const state = useAdministrationPublishers({
    ...query,
    cursor: pages.cursors.publishers,
  });
  const returnTo = publisherAdministrationListRoute({
    cursor: pages.cursors.publishers,
    role: query.role,
    status: query.status,
  });

  return (
    <AdministrationPage
      lead={translateCopy("administrationpublishersdata.viewAndManagePublisherAccountStatusPermissionsReleasesAnd")}
      section="publishers"
      title={translateCopy("administrationpublishersdata.publisherManagement")}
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
          <PublisherList
            pager={pages.pager('publishers', {
              nextCursor: state.data?.nextCursor,
              pending: state.isLoading,
            })}
            publishers={state.data}
            role={query.role}
            status={query.status}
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
          title={translateCopy("administrationpublishersdata.loadingPublishers")}
          description={translateCopy("administrationpublishersdata.loadingAccountAndPermissionSummariesForTheCurrentFilters")}
        />
      )}
    </AdministrationPage>
  );
}
