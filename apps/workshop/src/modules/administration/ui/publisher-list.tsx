'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/administration/ui/messages';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import {
  NativeSelect,
  NativeSelectOption,
} from '@daoyuan/ui/native-select';
import type { ReactNode } from 'react';

import type {
  WorkshopPublisherListReadModelV1,
} from '@/modules/identity/domain';
import { WorkshopNavigationLink } from '@/modules/shell/ui/WorkshopNavigationLink';

import {
  formatAdministrationDateTime,
  roleLabel,
  statusLabel,
} from './format';
import { publisherAdministrationDetailRoute } from '@/modules/administration/routes';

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
      <form action="/workshop/admin/publishers" className="c-toolbar c-admin-filters" method="get">
        <label className="c-admin-filters__field">
          <span>{translateCopy("accountStatus")}</span>
          <NativeSelect defaultValue={status} name="status">
            <NativeSelectOption value="all">{translateCopy("allStatuses")}</NativeSelectOption>
            <NativeSelectOption value="active">{translateCopy("active")}</NativeSelectOption>
            <NativeSelectOption value="banned">{translateCopy("banned")}</NativeSelectOption>
          </NativeSelect>
        </label>
        <label className="c-admin-filters__field">
          <span>{translateCopy("accountPermissions")}</span>
          <NativeSelect defaultValue={role} name="role">
            <NativeSelectOption value="all">{translateCopy("allRoles")}</NativeSelectOption>
            <NativeSelectOption value="moderator">{translateCopy("reviewer")}</NativeSelectOption>
            <NativeSelectOption value="admin">{translateCopy("administrator")}</NativeSelectOption>
          </NativeSelect>
        </label>
        <Button type="submit" variant="outline">{translateCopy("filter")}</Button>
      </form>

      {publishers.items.length === 0 ? (
        <div className="c-empty">
          <p className="c-empty__title">{translateCopy("noMatchingPublishers")}</p>
          <p className="c-empty__description">
            {translateCopy("noPublishersMatchTheseFiltersChangeTheAccountStatus")}</p>
        </div>
      ) : (
        <div className="c-rowlist">
          {publishers.items.map((publisher) => (
            <div className="c-rowlist__row" key={publisher.publisherId}>
              <div className="c-admin-row__main">
                <div className="c-admin-row__title">
                  <h3 className="c-admin-row__name">{publisher.displayName}</h3>
                  <Badge variant={publisher.status === 'banned' ? 'destructive' : 'secondary'}>
                    {statusLabel(publisher.status, locale)}
                  </Badge>
                  {publisher.roles.map((publisherRole) => (
                    <Badge key={publisherRole} variant="outline">
                      {roleLabel(publisherRole, locale)}
                    </Badge>
                  ))}
                </div>
                <p className="c-admin-row__id">
                  @{publisher.username} · <span className="c-mono">{publisher.publisherId}</span>
                </p>
                <dl className="c-admin-facts">
                  <div className="c-admin-facts__item">
                    <dt>{translateCopy("package")}</dt>
                    <dd>{publisher.packageCount}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>{translateCopy("published")}</dt>
                    <dd>{publisher.publishedPackageCount}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>{translateCopy("publishedVersion")}</dt>
                    <dd>{publisher.releaseCount}</dd>
                  </div>
                  <div className="c-admin-facts__item">
                    <dt>{translateCopy("recentActivity")}</dt>
                    <dd>{formatAdministrationDateTime(publisher.lastSeenAt, locale)}</dd>
                  </div>
                </dl>
              </div>
              <div className="c-admin-row__actions">
                <Button asChild variant="outline">
                  <WorkshopNavigationLink href={publisherAdministrationDetailRoute(publisher.publisherId)}>
                    {translateCopy("viewDetails")}</WorkshopNavigationLink>
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {pager}
    </section>
  );
}
