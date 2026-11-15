'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';
import { Badge } from '@daoyuan/ui/badge';
import type { ReactNode } from 'react';

import type {
  WorkshopPublisherListReadModelV1,
} from '@daoyuan/workshop-governance/identity/domain';

import {
  AdministrationFilter,
  AdministrationIdentity,
  AdministrationToolbar,
} from './administration-list';
import {
  formatAdministrationDateTime,
  roleLabel,
  statusBadgeVariant,
  statusLabel,
} from './format';
import {
  publisherAdministrationDetailRoute,
  publisherAdministrationListRoute,
} from '@daoyuan/workshop-governance/administration/routes';

export function PublisherList({
  publishers,
  status,
  role,
  pager,
}: Readonly<{
  publishers: WorkshopPublisherListReadModelV1;
  status: 'active' | 'all' | 'banned';
  role: 'admin' | 'all' | 'moderator';
  pager?: ReactNode;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  return (
    <section aria-label={translateCopy("publisherlist.publishers")} className="l-stack">
      <AdministrationToolbar>
        <AdministrationFilter
          label={translateCopy("publisherlist.status")}
          options={([
            ['all', translateCopy("publisherlist.all")],
            ['active', translateCopy("active")],
            ['banned', translateCopy("banned")],
          ] as const).map(([value, label]) => ({ value, label, href: publisherAdministrationListRoute({ status: value, role }) }))}
          value={status}
        />
        <AdministrationFilter
          label={translateCopy("publisherlist.role")}
          options={([
            ['all', translateCopy("publisherlist.all")],
            ['moderator', translateCopy("reviewer")],
            ['admin', translateCopy("administrator")],
          ] as const).map(([value, label]) => ({ value, label, href: publisherAdministrationListRoute({ status, role: value }) }))}
          value={role}
        />
      </AdministrationToolbar>

      {publishers.items.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">{translateCopy("noMatchingPublishers")}</p>
          <p className="c-empty__description">
            {translateCopy("noPublishersMatchTheseFiltersChangeTheAccountStatus")}</p>
        </div>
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
                      title={publisher.displayName}
                      toneKey={publisher.publisherId}
                    />
                  </td>
                  <td>
                    {publisher.roles.length > 0 ? (
                      <div className="c-admin-table__badges">
                        {publisher.roles.map((publisherRole) => (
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
