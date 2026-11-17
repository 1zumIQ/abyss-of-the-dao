'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import {
  publisherAdministrationListRoute,
} from '@daoyuan/workshop-governance/administration/routes';
import type {
  ListWorkshopPublishersQueryV1,
} from '@daoyuan/workshop-governance/identity/domain';
import { useCursorPages } from '@daoyuan/workshop-client/shell/use-cursor-pages';

import { AdministrationPage } from '../admin-page';
import { useAdministrationSearch } from '../administration-list';
import { PublisherList } from '../publisher-list';
import { AdministrationDataState } from './AdministrationDataState';
import { useAdministrationPublishers } from './hooks';

export function PublishersData({
  query,
}: Readonly<{ query: ListWorkshopPublishersQueryV1 }>) {
  const translateCopy = useTranslations(messages);
  const pages = useCursorPages({
    initial: { publishers: query.cursor },
    hrefFor: (cursors) => publisherAdministrationListRoute({
      cursor: cursors.publishers,
      role: query.role,
      search: query.search,
      status: query.status,
    }),
  });
  const search = useAdministrationSearch({
    hrefFor: (text) => publisherAdministrationListRoute({
      role: query.role,
      search: text,
      status: query.status,
    }),
    label: translateCopy("administrationpublishersdata.searchPublishers"),
    placeholder: translateCopy("administrationpublishersdata.searchNameUsernameOrPublisherId"),
    value: query.search,
  });
  const state = useAdministrationPublishers({
    ...query,
    cursor: pages.cursors.publishers,
  });
  const returnTo = publisherAdministrationListRoute({
    cursor: pages.cursors.publishers,
    role: query.role,
    search: query.search,
    status: query.status,
  });

  return (
    <AdministrationPage
      lead={translateCopy("administrationpublishersdata.viewAndManagePublisherAccountStatusPermissionsReleasesAnd")}
      search={search}
      section="publishers"
      title={translateCopy("administrationpublishersdata.publishers")}
    >
      <AdministrationDataState
        loadingDescription={translateCopy("administrationpublishersdata.loadingAccountAndPermissionSummariesForTheCurrentFilters")}
        loadingTitle={translateCopy("administrationpublishersdata.loadingPublishers")}
        returnTo={returnTo}
        state={state}
      >
        {(publishers) => (
          <PublisherList
            pager={pages.pager('publishers', {
              caption: translateCopy("administrationpublishersdata.perPage", { count: query.limit }),
              nextCursor: publishers.nextCursor,
              pending: state.isLoading,
            })}
            publishers={publishers}
            query={query}
            search={search}
          />
        )}
      </AdministrationDataState>
    </AdministrationPage>
  );
}
