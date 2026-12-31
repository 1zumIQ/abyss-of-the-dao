'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import {
  publisherAdministrationListRoute,
} from '@daoyuan/workshop-administration/routes';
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
    hrefFor: (cursors) => publisherAdministrationListRoute({ ...query, cursor: cursors.publishers }),
  });
  const search = useAdministrationSearch({
    hrefFor: (text) => publisherAdministrationListRoute({ ...query, cursor: null, search: text }),
    label: translateCopy("administrationpublishersdata.searchPublishers"),
    placeholder: translateCopy("administrationpublishersdata.searchNameUsernameOrPublisherId"),
    value: query.search,
  });
  const current = { ...query, cursor: pages.cursors.publishers };
  const state = useAdministrationPublishers(current);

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
        returnTo={publisherAdministrationListRoute(current)}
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
