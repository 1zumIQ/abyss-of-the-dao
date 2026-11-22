'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './publisher-messages';
import { Badge } from '@daoyuan/ui/badge';
import type { MobileShellSearchRegistration } from '@daoyuan/ui/mobile-shell';
import type { ReactNode } from 'react';

import type {
  ListWorkshopPublishersQueryV1,
  WorkshopPublisherListReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';

import {
  AdministrationEmptyResults,
  AdministrationFilter,
  AdministrationIdentity,
  AdministrationResultCount,
  AdministrationSearchField,
  AdministrationToolbar,
} from './administration-list';
import {
  formatAdministrationDateTime,
  roleLabel,
  rolesByRank,
  statusBadgeVariant,
  statusLabel,
} from './format';
import {
  publisherAdministrationDetailRoute,
  publisherAdministrationListRoute,
} from '@daoyuan/workshop-governance/administration/routes';

export function PublisherList({
  publishers,
  query,
  search,
  pager,
}: Readonly<{
  publishers: WorkshopPublisherListReadModelV1;
  /** The list query the URL holds; filters keep its search and return to the first page. */
  query: Pick<ListWorkshopPublishersQueryV1, 'role' | 'search' | 'status'>;
  search: MobileShellSearchRegistration;
  pager?: ReactNode;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  return (
    <section aria-label={translateCopy("publisherlist.publishers")} className="l-stack">
      <AdministrationToolbar>
        <AdministrationSearchField search={search} />
        <AdministrationFilter
          label={translateCopy("publisherlist.status")}
          options={([
            ['all', translateCopy("publisherlist.all")],
            ['active', translateCopy("active")],
            ['banned', translateCopy("banned")],
          ] as const).map(([value, label]) => ({ value, label, href: publisherAdministrationListRoute({ role: query.role, search: query.search, status: value }) }))}
          value={query.status}
        />
        <AdministrationFilter
          label={translateCopy("publisherlist.role")}
          options={([
            ['all', translateCopy("publisherlist.all")],
            ['moderator', translateCopy("reviewer")],
            ['admin', translateCopy("administrator")],
          ] as const).map(([value, label]) => ({ value, label, href: publisherAdministrationListRoute({ role: value, search: query.search, status: query.status }) }))}
          value={query.role}
        />
        <AdministrationResultCount count={publishers.items.length} />
      </AdministrationToolbar>

      {publishers.items.length === 0 ? (
        <AdministrationEmptyResults
          clearHref={query.search !== '' || query.status !== 'all' || query.role !== 'all'
            ? publisherAdministrationListRoute()
            : null}
          description={translateCopy("publisherlist.changeTheSearchAccountStatusOrRole")}
          title={translateCopy("noMatchingPublishers")}
        />
      ) : (
        <div className="c-admin-table">
          <table>
            <thead>
              <tr>
                <th scope="col">{translateCopy("publisherlist.publisher")}</th>
                <th scope="col">{translateCopy("publisherlist.roles")}</th>
                <th scope="col">{translateCopy("publisherlist.status")}</th>
                <th data-align="end" scope="col">{translateCopy("publisherlist.works")}</th>
                <th data-align="end" scope="col">{translateCopy("published")}</th>
                <th data-align="end" scope="col">{translateCopy("publisherlist.versions")}</th>
                <th scope="col">{translateCopy("publisherlist.lastActive")}</th>
              </tr>
            </thead>
            <tbody>
              {publishers.items.map((publisher) => (
                <tr key={publisher.publisherId}>
                  <td data-cell="primary">
                    <AdministrationIdentity
                      context={`@${publisher.username}`}
                      href={publisherAdministrationDetailRoute(publisher.publisherId)}
                      shape="round"
                      title={publisher.displayName}
                      toneKey={publisher.publisherId}
                    />
                  </td>
                  <td>
                    {publisher.roles.length > 0 ? (
                      <div className="c-admin-table__badges">
                        {rolesByRank(publisher.roles).map((publisherRole) => (
                          <Badge key={publisherRole} variant="outline">
                            {roleLabel(publisherRole, locale)}
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <span className="c-admin-table__none">
                        <span aria-hidden="true">—</span>
                        <span className="sr-only">{translateCopy("publisherlist.noRoles")}</span>
                      </span>
                    )}
                  </td>
                  <td>
                    <Badge variant={statusBadgeVariant(publisher.status)}>
                      {statusLabel(publisher.status, locale)}
                    </Badge>
                  </td>
                  <td data-align="end">{publisher.packageCount}</td>
                  <td data-align="end">{publisher.publishedPackageCount}</td>
                  <td data-align="end">{publisher.releaseCount}</td>
                  <td>{formatAdministrationDateTime(publisher.lastSeenAt, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pager}
    </section>
  );
}
